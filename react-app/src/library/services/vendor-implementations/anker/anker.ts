import { ImplementationConfig, VendorImplementation } from '../vendor-implementation';
import { CallInfo } from '../../../types/call-info';
import DeviceInfo from '../../../types/device-info';
import { checkWebHidSupport } from '../../../utils';

const DEVICE_FILTER = { vendorId: 0x291a, productId: 0x3308 };
const matchesDevice = (device: HIDDevice): boolean =>
  device.vendorId === DEVICE_FILTER.vendorId && device.productId === DEVICE_FILTER.productId;

export default class AnkerService extends VendorImplementation {
  private static instance: AnkerService;
  private device: HIDDevice = null;
  private generation = 0;
  private writeQueue: Promise<void> = Promise.resolve();
  private activeCalls = new Map<string, boolean>();
  private callRevision = 0;
  private pendingConversationId: string = null;
  private callActionPending = false;
  private synchronizing = false;
  private disconnecting: Promise<void> = null;

  static getInstance (config: ImplementationConfig): AnkerService {
    if (!AnkerService.instance || config.createNew) {
      AnkerService.instance = new AnkerService(config);
    }
    return AnkerService.instance;
  }

  constructor (config: ImplementationConfig) {
    super({ ...config, vendorName: 'Anker' });
  }

  isSupported (): boolean {
    return !!checkWebHidSupport(this.config, 'anker');
  }

  get isDeviceAttached (): boolean {
    return !!this.device?.opened;
  }

  get deviceInfo (): DeviceInfo {
    return this.device ? { ProductName: this.device.productName } : null;
  }

  deviceLabelMatchesVendor (label: string): boolean {
    return /\bPowerConf\s+S330\b/i.test(label || '');
  }

  private handleDisconnect = (event: HIDConnectionEvent): void => {
    if (event.device === this.device) {
      ++this.generation;
      this.device.removeEventListener('inputreport', this.handleInput);
      this.device = null;
      this.changeConnectionStatus({ isConnected: false, isConnecting: false });
    }
  };

  private handleConnect = (event: HIDConnectionEvent): void => {
    if (matchesDevice(event.device)) {
      this.connect().catch(error => this.logger.error(error));
    }
  };

  async connect (): Promise<void> {
    if (this.disconnecting) await this.disconnecting;
    const generation = ++this.generation;
    this.changeConnectionStatus({ isConnected: false, isConnecting: true });
    navigator.hid.addEventListener('disconnect', this.handleDisconnect);
    navigator.hid.addEventListener('connect', this.handleConnect);
    const attach = async (devices: HIDDevice[]): Promise<void> => {
      if (generation !== this.generation) return;
      const device = devices.find(matchesDevice);
      if (!device) {
        this.changeConnectionStatus({ isConnected: false, isConnecting: false });
        return;
      }
      if (!device.opened) await device.open();
      if (generation !== this.generation) {
        // A newer connection may already own the same device.
        if (device !== this.device) await device.close();
        return;
      }
      this.device?.removeEventListener('inputreport', this.handleInput);
      this.device = device;
      await this.syncHardware();
      if (generation !== this.generation) return;
      device.addEventListener('inputreport', this.handleInput);
      this.changeConnectionStatus({ isConnected: true, isConnecting: false });
    };
    const attempt = async (devices: HIDDevice[]): Promise<void> => {
      try {
        await attach(devices);
      } catch (error) {
        if (generation === this.generation) await this.disconnect();
        throw error;
      }
    };
    try {
      const devices = await navigator.hid.getDevices();
      if (generation !== this.generation) return;
      if (devices.some(matchesDevice)) {
        await attempt(devices);
      } else {
        this.requestWebHidPermissions(async () => {
          if (generation !== this.generation) return;
          try {
            await attempt(await navigator.hid.requestDevice({ filters: [DEVICE_FILTER] }));
          } catch (error) {
            if (generation === this.generation) {
              this.changeConnectionStatus({ isConnected: false, isConnecting: false });
            }
            throw error;
          }
        });
      }
    } catch (error) {
      if (generation === this.generation) {
        this.changeConnectionStatus({ isConnected: false, isConnecting: false });
      }
      throw error;
    }
  }

  private sendReport (reportId: number, value: number): Promise<void> {
    return this.writeReports([[reportId, value]]);
  }

  private writeReports (reports: number[][], synchronize = false): Promise<void> {
    const device = this.device;
    const generation = this.generation;
    const write = this.writeQueue.then(async () => {
      if (!device?.opened || device !== this.device || generation !== this.generation) {
        throw new Error('Anker S330 disconnected');
      }
      this.synchronizing = synchronize;
      try {
        for (const [reportId, value] of reports) {
          if (generation !== this.generation) return;
          const payload = new Uint8Array(12);
          payload[0] = value;
          await device.sendReport(reportId, payload);
        }
      } finally {
        this.synchronizing = false;
      }
    });
    this.writeQueue = write.catch(() => undefined);
    return write;
  }

  private async syncHardware (): Promise<void> {
    const ringing = !!this.pendingConversationId;
    const offHook = this.activeCalls.size > 0;
    const muted = this.isMuted;
    const held = offHook && Array.from(this.activeCalls.values()).every(value => value);
    // Off-hook must precede mute/hold because report 6 resets the other indicators.
    await this.writeReports([[6, offHook ? 2 : 0], [3, ringing ? 1 : 0],
      [4, muted ? 1 : 0], [5, held ? 1 : 0]], true);
  }

  private handleInput = (event: HIDInputReportEvent): void => {
    if (event.reportId !== 2 || !event.data.byteLength || this.callActionPending || this.synchronizing) return;
    const value = event.data.getUint8(0);
    const conversationId = this.pendingConversationId || Array.from(this.activeCalls.keys()).pop();
    if (!conversationId) return;
    if (value & 2) {
      const answering = !!this.pendingConversationId;
      const generation = this.generation;
      this.callActionPending = true;
      const action = answering ? this.answerCall(conversationId) : this.endCall(conversationId);
      action.then(() => {
        if (generation !== this.generation) return;
        if (answering && this.activeCalls.has(conversationId)) {
          this.deviceAnsweredCall({ conversationId, name: 'OffHook' });
        } else if (!answering) {
          this.deviceEndedCall({ conversationId, name: 'OnHook' });
        }
      }).catch(error => this.logger.error(error))
        .finally(() => { this.callActionPending = false; });
      return;
    }
    // Reports contain the mute state, rather than a mute-button edge.
    if (this.activeCalls.size && !!(value & 8) !== this.isMuted) {
      this.isMuted = !!(value & 8);
      this.deviceMuteChanged({ conversationId, isMuted: this.isMuted, name: 'Mute' });
    }
  };

  async incomingCall ({ conversationId }: CallInfo): Promise<void> {
    ++this.callRevision;
    this.pendingConversationId = conversationId;
    await this.sendReport(3, 1);
  }

  async outgoingCall ({ conversationId }: CallInfo): Promise<void> {
    await this.answerCall(conversationId);
  }

  async answerCall (conversationId: string): Promise<void> {
    const revision = ++this.callRevision;
    const generation = this.generation;
    const previousCalls = new Map(this.activeCalls);
    const previousPending = this.pendingConversationId;
    const previousMuted = this.isMuted;
    if (this.pendingConversationId === conversationId) this.pendingConversationId = null;
    if (!this.activeCalls.size) this.isMuted = false;
    this.activeCalls.set(conversationId, false);
    try {
      await this.syncHardware();
    } catch (error) {
      if (revision === this.callRevision && generation === this.generation) {
        this.activeCalls = previousCalls;
        this.pendingConversationId = previousPending;
        this.isMuted = previousMuted;
      }
      throw error;
    }
  }

  async rejectCall (conversationId: string): Promise<void> {
    ++this.callRevision;
    if (this.pendingConversationId === conversationId) this.pendingConversationId = null;
    await this.syncHardware();
  }

  async endCall (conversationId: string): Promise<void> {
    ++this.callRevision;
    this.activeCalls.delete(conversationId);
    if (this.pendingConversationId === conversationId) this.pendingConversationId = null;
    if (!this.activeCalls.size) this.isMuted = false;
    await this.syncHardware();
  }

  async endAllCalls (): Promise<void> {
    ++this.callRevision;
    this.activeCalls.clear();
    this.pendingConversationId = null;
    this.isMuted = false;
    await this.syncHardware();
  }

  async setMute (muted: boolean): Promise<void> {
    this.isMuted = muted;
    await this.sendReport(4, muted ? 1 : 0);
  }

  async setHold (conversationId: string, held: boolean): Promise<void> {
    if (this.activeCalls.has(conversationId)) {
      this.activeCalls.set(conversationId, held);
      await this.sendReport(5, Array.from(this.activeCalls.values()).every(value => value) ? 1 : 0);
    }
  }

  async disconnect (): Promise<void> {
    if (this.disconnecting) return this.disconnecting;
    this.disconnecting = this.closeDevice();
    try {
      await this.disconnecting;
    } finally {
      this.disconnecting = null;
    }
  }

  private async closeDevice (): Promise<void> {
    ++this.generation;
    navigator.hid.removeEventListener('disconnect', this.handleDisconnect);
    navigator.hid.removeEventListener('connect', this.handleConnect);
    const device = this.device;
    device?.removeEventListener('inputreport', this.handleInput);
    try {
      if (device?.opened) await this.endAllCalls();
    } finally {
      this.device = null;
      this.activeCalls.clear();
      this.pendingConversationId = null;
      this.isMuted = false;
      try {
        if (device?.opened) await device.close();
      } finally {
        this.changeConnectionStatus({ isConnected: false, isConnecting: false });
      }
    }
  }
}
