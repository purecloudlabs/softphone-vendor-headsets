import DellService from './dell';
import * as utils from '../../../utils';

const VENDOR_ID = 0x413c;
const PRODUCT_IDS = [0xa53a, 0xa53c, 0xa546];
const REPORT_ID = 0x05;

const createMockDevice = (overrides: Record<string, any> = {}) => {
  let inputReportHandler: ((event: any) => void) | undefined;
  const device = {
    vendorId: VENDOR_ID,
    productId: PRODUCT_IDS[0],
    productName: 'Dell Headset',
    opened: false,
    collections: [{
      usagePage: 0x000b,
      usage: 0x0005,
      inputReports: [{ reportId: REPORT_ID }],
    }],
    open: jest.fn(async function (this: any) { this.opened = true; }),
    close: jest.fn(async function (this: any) { this.opened = false; }),
    sendReport: jest.fn().mockResolvedValue(undefined),
    addEventListener: jest.fn((eventName: string, handler: (event: any) => void) => {
      if (eventName === 'inputreport') inputReportHandler = handler;
    }),
    removeEventListener: jest.fn(),
    emitInputReport: (value: number, reportId = REPORT_ID) => inputReportHandler?.({
      reportId,
      data: { getUint8: jest.fn(() => value) },
    }),
    ...overrides,
  };

  return device;
};

const createDellService = () => {
  (DellService as any).instance = undefined;
  return DellService.getInstance({ logger: { debug: jest.fn(), info: jest.fn(), error: jest.fn(), warn: jest.fn() }, createNew: true });
};

describe('DellService', () => {
  let dellService: DellService;
  let devices: any[];
  let requestedDevices: any[];
  let requestDevice: jest.Mock;

  beforeEach(() => {
    dellService = createDellService();
    devices = [];
    requestedDevices = [];
    requestDevice = jest.fn(async () => {
      devices = requestedDevices;
    });

    Object.defineProperty(window.navigator, 'hid', {
      configurable: true,
      value: {
        getDevices: jest.fn(async () => devices),
        requestDevice,
      },
    });
    jest.spyOn(utils, 'checkWebHidSupport').mockReturnValue(true);
  });

  afterEach(async () => {
    if (dellService?.isConnected || dellService?.isConnecting) {
      await dellService.disconnect();
    }
    jest.restoreAllMocks();
  });

  describe('singleton and support', () => {
    it('returns the same instance unless createNew is requested', () => {
      expect(DellService.getInstance({ logger: console })).toBe(dellService);
      expect(DellService.getInstance({ logger: console, createNew: true })).not.toBe(dellService);
    });

    it('reports WebHID support and recognizes all supported Dell product IDs', () => {
      expect(dellService.isSupported()).toBe(true);
      expect(dellService.deviceLabelMatchesVendor('WH327 headset')).toBe(true);
      expect(dellService.deviceLabelMatchesVendor('Dell Pro Wired Headset')).toBe(true);
      PRODUCT_IDS.forEach(productId => {
        expect(dellService.deviceLabelMatchesVendor(`USB Headset (413c:${productId.toString(16)})`)).toBe(true);
      });
      expect(dellService.deviceLabelMatchesVendor('Unrelated headset')).toBe(false);
      expect(dellService.deviceLabelMatchesVendor(null as any)).toBe(false);
    });
  });

  describe('connect', () => {
    it.each(PRODUCT_IDS)('connects to Dell device product ID %s', async (productId) => {
      const device = createMockDevice({ productId });
      devices = [device];
      const statusSpy = jest.spyOn(dellService, 'changeConnectionStatus');

      await dellService.connect('Dell headset');

      expect(device.open).toHaveBeenCalledTimes(1);
      expect(device.addEventListener).toHaveBeenCalledWith('inputreport', expect.any(Function));
      expect(dellService.deviceInfo).toEqual({ ProductName: 'Dell Headset', deviceName: 'Dell Headset', attached: true });
      expect(dellService.isDeviceAttached).toBe(true);
      expect(statusSpy).toHaveBeenLastCalledWith({ isConnected: true, isConnecting: false });
    });

    it('does not restart the connecting state when a connection is already in progress', async () => {
      const device = createMockDevice();
      devices = [device];
      dellService.isConnecting = true;
      const statusSpy = jest.spyOn(dellService, 'changeConnectionStatus');

      await dellService.connect('Dell headset');

      expect(statusSpy).toHaveBeenCalledTimes(1);
      expect(statusSpy).toHaveBeenCalledWith({ isConnected: true, isConnecting: false });
    });

    it.each(PRODUCT_IDS)('connects product ID %s after requesting WebHID permission', async (productId) => {
      const device = createMockDevice({ productId });
      requestedDevices = [device];
      const permissionRequested = new Promise<() => Promise<void>>((resolve) => {
        dellService.once('webHidPermissionRequested', (event: any) => resolve(event.body.callback));
      });

      const connectPromise = dellService.connect('Dell headset');
      const grantPermission = await permissionRequested;
      await grantPermission();
      await connectPromise;

      expect(requestDevice).toHaveBeenCalledWith({ filters: [{
        usage: 0x0005,
        usagePage: 0x000b,
        vendorId: VENDOR_ID,
        productId: undefined,
      }] });
      expect(dellService.isConnected).toBe(true);
    });

    it('uses the product ID from the microphone label in the WebHID filter', async () => {
      const device = createMockDevice({ productId: PRODUCT_IDS[1] });
      requestedDevices = [device];
      const permissionRequested = new Promise<() => Promise<void>>((resolve) => {
        dellService.once('webHidPermissionRequested', (event: any) => resolve(event.body.callback));
      });

      const connectPromise = dellService.connect('Dell Headset (413c:a53c)');
      const grantPermission = await permissionRequested;
      await grantPermission();
      await connectPromise;

      expect(requestDevice).toHaveBeenCalledWith({ filters: [{
        usage: 0x0005,
        usagePage: 0x000b,
        vendorId: VENDOR_ID,
        productId: PRODUCT_IDS[1],
      }] });
      expect(dellService.isConnected).toBe(true);
    });

    it('handles an empty microphone label when requesting WebHID permission', async () => {
      requestedDevices = [];
      const permissionRequested = new Promise<() => Promise<void>>((resolve) => {
        dellService.once('webHidPermissionRequested', (event: any) => resolve(event.body.callback));
      });

      const connectPromise = dellService.connect(null as any);
      const grantPermission = await permissionRequested;
      await grantPermission();
      await connectPromise;

      expect(requestDevice).toHaveBeenCalledWith({ filters: [{
        usage: 0x0005,
        usagePage: 0x000b,
        vendorId: VENDOR_ID,
        productId: undefined,
      }] });
      expect(dellService.isConnected).toBe(false);
    });

    it('does not connect when no device is available after permission is granted', async () => {
      requestedDevices = [];
      const permissionRequested = new Promise<() => Promise<void>>((resolve) => {
        dellService.once('webHidPermissionRequested', (event: any) => resolve(event.body.callback));
      });

      const connectPromise = dellService.connect('Dell headset');
      const grantPermission = await permissionRequested;
      await grantPermission();
      await connectPromise;

      expect(dellService.isConnected).toBe(false);
      expect(dellService.isConnecting).toBe(false);
      expect(dellService.isDeviceAttached).toBe(false);
    });

    it('clears the connection state when permission is not granted before the 30 second timeout', async () => {
      jest.useFakeTimers();
      try {
        const permissionRequested = new Promise<void>((resolve) => {
          dellService.once('webHidPermissionRequested', () => resolve());
        });
        const errorSpy = jest.spyOn(dellService['logger'], 'error');

        const connectPromise = dellService.connect('Dell headset');
        await permissionRequested;
        jest.advanceTimersByTime(30000);
        await connectPromise;

        expect(errorSpy).toHaveBeenCalledWith(
          'Failed to connect Dell WH327 headset',
          expect.objectContaining({ message: 'Timed out waiting for Dell WH327 WebHID permission' })
        );
        expect(dellService.isConnected).toBe(false);
        expect(dellService.isConnecting).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      ['wrong product ID', { productId: 0xffff }],
      ['wrong usage', { collections: [{ usagePage: 0x000b, usage: 0x0001, inputReports: [{ reportId: REPORT_ID }] }] }],
      ['missing input reports', { collections: [{ usagePage: 0x000b, usage: 0x0005, inputReports: [] }] }],
      ['wrong report ID', { collections: [{ usagePage: 0x000b, usage: 0x0005, inputReports: [{ reportId: 0x04 }] }] }],
    ])('rejects a device with %s', async (_reason, overrides) => {
      const device = createMockDevice(overrides);
      devices = [device];
      requestedDevices = [];
      const permissionRequested = new Promise<() => Promise<void>>((resolve) => {
        dellService.once('webHidPermissionRequested', (event: any) => resolve(event.body.callback));
      });

      const connectPromise = dellService.connect('Dell headset');
      const grantPermission = await permissionRequested;
      await grantPermission();
      await connectPromise;

      expect(device.open).not.toHaveBeenCalled();
      expect(dellService.isConnected).toBe(false);
      expect(dellService.isDeviceAttached).toBe(false);
    });

    it('does not reopen a device that is already open', async () => {
      const device = createMockDevice({ opened: true });
      devices = [device];

      await dellService.connect('Dell headset');

      expect(device.open).not.toHaveBeenCalled();
      expect(dellService.isConnected).toBe(true);
    });

    it('disconnects, closes the device, and clears device state', async () => {
      const device = createMockDevice();
      devices = [device];
      await dellService.connect('Dell headset');

      await dellService.disconnect();

      expect(device.removeEventListener).toHaveBeenCalledWith('inputreport', expect.any(Function));
      expect(device.close).toHaveBeenCalledTimes(1);
      expect(dellService.deviceInfo).toBeNull();
      expect(dellService.isDeviceAttached).toBe(false);
      expect(dellService.isConnected).toBe(false);
    });

    it('disconnects cleanly when there is no active device', async () => {
      await dellService.disconnect();

      expect(dellService.isDeviceAttached).toBe(false);
      expect(dellService.isConnected).toBe(false);
    });

    it('does not close a device that is already closed', async () => {
      const device = createMockDevice({ opened: true });
      devices = [device];
      await dellService.connect('Dell headset');
      device.opened = false;

      await dellService.disconnect();

      expect(device.close).not.toHaveBeenCalled();
      expect(dellService.isDeviceAttached).toBe(false);
    });
  });

  describe('HID reports and call state synchronization', () => {
    let device: ReturnType<typeof createMockDevice>;

    beforeEach(async () => {
      device = createMockDevice();
      devices = [device];
      await dellService.connect('Dell headset');
    });

    it('uses the descriptor Report ID for output reports and sends incoming/answer call state', async () => {
      await dellService.incomingCall({ conversationId: 'incoming-1' });
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0100]));

      await dellService.answerCall('incoming-1');
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0001]));
    });

    it('does not send state when the headset is disconnected', async () => {
      await dellService.disconnect();
      await dellService.incomingCall({ conversationId: 'offline-call' });
      expect(device.sendReport).not.toHaveBeenCalled();
    });

    it('rejects a matching pending call and leaves a different conversation untouched', async () => {
      await dellService.incomingCall({ conversationId: 'reject-me' });
      await dellService.rejectCall('another-call');
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0100]));

      await dellService.rejectCall('reject-me');
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0]));
    });

    it('ignores answer and end requests for conversations that are not pending or active', async () => {
      await dellService.incomingCall({ conversationId: 'pending-call' });
      const reportsAfterIncoming = device.sendReport.mock.calls.length;

      await dellService.answerCall('other-call');
      await dellService.endCall('other-call');

      expect(device.sendReport).toHaveBeenCalledTimes(reportsAfterIncoming);
    });

    it('answers automatically even without a pending incoming call', async () => {
      await dellService.answerCall('auto-answer-call', true);
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0001]));
    });

    it('does not call answerCall when the Hook button is pressed without a pending call', () => {
      const answerCallSpy = jest.spyOn(dellService, 'answerCall');

      device.emitInputReport(0b0001);

      expect(answerCallSpy).not.toHaveBeenCalled();
    });

    it('keeps a pending incoming call when another active call ends', async () => {
      await dellService.outgoingCall({ conversationId: 'active-call-a' });
      await dellService.incomingCall({ conversationId: 'pending-call-b' });

      await dellService.endCall('active-call-a');

      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0100]));

      await dellService.answerCall('pending-call-b');
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0001]));
    });

    it('keeps headset call state when another active call remains', async () => {
      await dellService.outgoingCall({ conversationId: 'active-call-a' });
      const reportsBeforeEnd = device.sendReport.mock.calls.length;

      await dellService.endCall('active-call-a', true);

      expect(device.sendReport).toHaveBeenCalledTimes(reportsBeforeEnd);
    });

    it('does not toggle mute when the mute button is pressed without an active call', async () => {
      const muteHandler = jest.fn();
      dellService.on('deviceMuteStatusChanged', muteHandler);

      device.emitInputReport(0b0010);

      expect(muteHandler).not.toHaveBeenCalled();
      expect(device.sendReport).not.toHaveBeenCalled();
    });

    it('synchronizes outgoing call, hold, mute, and end call state to the headset', async () => {
      await dellService.outgoingCall({ conversationId: 'outgoing-1' });
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0001]));

      await dellService.setHold('outgoing-1', true);
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b1001]));

      await dellService.setMute(true);
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b1011]));

      await dellService.endCall('outgoing-1');
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0]));
      expect(dellService.isMuted).toBe(false);
    });

    it('emits answer and hangup events when the off-hook bit changes', async () => {
      const answerHandler = jest.fn();
      const endedHandler = jest.fn();
      dellService.on('deviceAnsweredCall', answerHandler);
      dellService.on('deviceEndedCall', endedHandler);
      await dellService.incomingCall({ conversationId: 'button-call' });

      device.emitInputReport(0b0001);
      expect(answerHandler).toHaveBeenCalledWith(expect.objectContaining({
        body: expect.objectContaining({ name: 'OffHook', conversationId: 'button-call' }),
      }));

      device.emitInputReport(0);
      expect(endedHandler).toHaveBeenCalledWith(expect.objectContaining({
        body: expect.objectContaining({ name: 'OnHook', conversationId: 'button-call' }),
      }));
    });

    it('emits mute events and toggles mute state from the headset mute button', async () => {
      await dellService.outgoingCall({ conversationId: 'mute-call' });
      const muteHandler = jest.fn();
      dellService.on('deviceMuteStatusChanged', muteHandler);

      device.emitInputReport(0b0011);
      expect(muteHandler).toHaveBeenCalledWith(expect.objectContaining({
        body: expect.objectContaining({ isMuted: true, conversationId: 'mute-call' }),
      }));
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0011]));

      device.emitInputReport(0b0001);
      device.emitInputReport(0b0011);
      expect(muteHandler).toHaveBeenLastCalledWith(expect.objectContaining({
        body: expect.objectContaining({ isMuted: false, conversationId: 'mute-call' }),
      }));
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0b0001]));
    });

    it('rejects a pending call when the headset reject button is pressed', async () => {
      const rejectHandler = jest.fn();
      dellService.on('deviceRejectedCall', rejectHandler);
      await dellService.incomingCall({ conversationId: 'reject-button-call' });

      device.emitInputReport(0b10000000);

      expect(rejectHandler).toHaveBeenCalledTimes(1);
      expect(rejectHandler).toHaveBeenCalledWith(expect.objectContaining({
        body: expect.objectContaining({ name: 'Reject', conversationId: 'reject-button-call' }),
      }));
      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0]));
    });

    it('does not emit repeated reject events while the reject button remains pressed', async () => {
      const rejectHandler = jest.fn();
      dellService.on('deviceRejectedCall', rejectHandler);
      await dellService.incomingCall({ conversationId: 'reject-button-call' });

      device.emitInputReport(0b10000000);
      device.emitInputReport(0b10000000);

      expect(rejectHandler).toHaveBeenCalledTimes(1);
    });

    it('does not reject a call when there is no pending incoming call', () => {
      const rejectHandler = jest.fn();
      dellService.on('deviceRejectedCall', rejectHandler);

      device.emitInputReport(0b10000000);

      expect(rejectHandler).not.toHaveBeenCalled();
      expect(device.sendReport).not.toHaveBeenCalled();
    });

    it('ignores reports with a different Report ID', async () => {
      const answerHandler = jest.fn();
      dellService.on('deviceAnsweredCall', answerHandler);
      await dellService.incomingCall({ conversationId: 'wrong-report' });

      device.emitInputReport(0b0001, 0x04);

      expect(answerHandler).not.toHaveBeenCalled();
    });

    it('ends all calls and clears the call flags', async () => {
      await dellService.outgoingCall({ conversationId: 'active-call' });
      await dellService.setMute(true);
      await dellService.setHold('active-call', true);

      await dellService.endAllCalls();

      expect(device.sendReport).toHaveBeenLastCalledWith(REPORT_ID, new Uint8Array([0]));
      expect(dellService.isMuted).toBe(false);
    });
  });
});
