import AnkerService from './anker';

const logger = { debug: jest.fn(), error: jest.fn() };
const flush = async (): Promise<void> => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const deferred = (): { promise: Promise<void>; resolve: () => void } => {
  let resolve: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
};

describe('Anker S330', () => {
  let service: AnkerService;
  let device: any;
  let hid: any;
  let input: (event: any) => void;
  let listeners: Record<string, (event: any) => void>;
  const reports = (): number[][] => device.sendReport.mock.calls.map(([id, data]) => [id, ...data]);
  const states = (): number[][] => reports().slice(-3).map(report => report.slice(0, 2));
  const receive = (value: number, reportId = 2, empty = false): void => {
    input({ reportId, data: new DataView(new Uint8Array(empty ? [] : [value]).buffer) });
  };

  beforeEach(() => {
    listeners = {};
    device = {
      vendorId: 0x291a, productId: 0x3308, productName: 'Anker PowerConf S330', opened: false,
      open: jest.fn(async () => { device.opened = true; }),
      close: jest.fn(async () => { device.opened = false; }),
      sendReport: jest.fn().mockResolvedValue(undefined),
      addEventListener: jest.fn((name, callback) => { input = callback; }),
      removeEventListener: jest.fn()
    };
    hid = {
      getDevices: jest.fn().mockResolvedValue([device]),
      requestDevice: jest.fn().mockResolvedValue([device]),
      addEventListener: jest.fn((name, callback) => { listeners[name] = callback; }),
      removeEventListener: jest.fn()
    };
    Object.defineProperty(navigator, 'hid', { configurable: true, value: hid });
    service = AnkerService.getInstance({ logger, createNew: true });
  });

  afterEach(() => { jest.restoreAllMocks(); delete (window as any)._HostedContextFunctions; });

  it('reuses its singleton and recognizes only S330 microphone labels', () => {
    expect(AnkerService.getInstance({ logger })).toBe(service);
    expect(service.deviceLabelMatchesVendor('Microphone (Anker PowerConf S330)')).toBe(true);
    expect(service.deviceLabelMatchesVendor('powerconf s330 (291a:3308)')).toBe(true);
    for (const label of [null, '', 'PowerConf S3', 'Anker PowerConf C200']) {
      expect(service.deviceLabelMatchesVendor(label)).toBe(false);
    }
    expect(service.isSupported()).toBe(true);
    Object.defineProperty(navigator, 'hid', { configurable: true, value: undefined });
    expect(service.isSupported()).toBe(false);
    (window as any)._HostedContextFunctions = {};
    expect(service.isSupported()).toBe(false);
    const hosted = AnkerService.getInstance({ logger, createNew: true, useWebHidOnDesktopAnker: true,
      hostedContext: { supportsWebHid: () => true } });
    expect(hosted.isSupported()).toBe(true);
  });

  it('opens and initializes a permitted device with 12-byte reports and cleans up', async () => {
    expect(service.deviceInfo).toBeNull();
    expect(service.isDeviceAttached).toBe(false);
    await service.connect();
    expect(service.isConnected).toBe(true);
    expect(service.isDeviceAttached).toBe(true);
    expect(service.deviceInfo.ProductName).toBe('Anker PowerConf S330');
    expect(states()).toEqual([[6, 0], [3, 0], [4, 0]]);
    expect(reports().every(report => report.length === 13 && report.slice(2).every(value => value === 0))).toBe(true);
    await service.disconnect();
    expect(device.close).toHaveBeenCalledTimes(1);
    expect(device.removeEventListener).toHaveBeenCalledWith('inputreport', input);
    expect(hid.removeEventListener).toHaveBeenCalledTimes(2);
    expect(service.isConnected).toBe(false);
    await service.disconnect();
  });

  it('requests permission only for the exact USB identifiers', async () => {
    hid.getDevices.mockResolvedValue([{ vendorId: 0x291a, productId: 1 }, { vendorId: 1, productId: 0x3308 }]);
    const request = jest.fn();
    service.on('webHidPermissionRequested', request);
    await service.connect();
    await request.mock.calls[0][0].body.callback();
    expect(hid.requestDevice).toHaveBeenCalledWith({ filters: [{ vendorId: 0x291a, productId: 0x3308 }] });
    expect(service.isConnected).toBe(true);
  });

  it('handles a dismissed picker and a stale permission callback', async () => {
    hid.getDevices.mockResolvedValue([]);
    hid.requestDevice.mockResolvedValue([]);
    const request = jest.fn();
    service.on('webHidPermissionRequested', request);
    await service.connect();
    await request.mock.calls[0][0].body.callback();
    expect(service.isConnecting).toBe(false);
    await service.connect();
    await service.disconnect();
    hid.requestDevice.mockClear();
    await request.mock.calls[1][0].body.callback();
    expect(hid.requestDevice).not.toHaveBeenCalled();
  });

  it('propagates picker and discovery failures and clears connecting status', async () => {
    hid.getDevices.mockRejectedValueOnce(new Error('lookup'));
    await expect(service.connect()).rejects.toThrow('lookup');
    expect(service.isConnecting).toBe(false);
    hid.getDevices.mockResolvedValue([]);
    hid.requestDevice.mockRejectedValue(new Error('denied'));
    const request = jest.fn();
    service.on('webHidPermissionRequested', request);
    await service.connect();
    await expect(request.mock.calls[0][0].body.callback()).rejects.toThrow('denied');
    expect(service.isConnecting).toBe(false);
  });

  it('ignores irrelevant reports and emits changes from mute state reports once', async () => {
    await service.connect();
    const mute = jest.fn();
    service.on('deviceMuteStatusChanged', mute);
    receive(9);
    await service.outgoingCall({ conversationId: 'a' });
    receive(9, 1);
    receive(9, 2, true);
    receive(9); receive(9); receive(1);
    expect(mute.mock.calls.map(call => call[0].body.isMuted)).toEqual([true, false]);
    await service.setMute(true);
    receive(9);
    expect(mute).toHaveBeenCalledTimes(2);
  });

  it('initializes hardware before emitting answer, then handles mute and hangup', async () => {
    await service.connect();
    await service.incomingCall({ conversationId: 'a' });
    const answer = jest.fn(() => { expect(states()).toEqual([[6, 2], [3, 0], [4, 0]]); });
    const ended = jest.fn();
    service.on('deviceAnsweredCall', answer);
    service.on('deviceEndedCall', ended);
    receive(3); receive(3);
    await flush();
    expect(answer).toHaveBeenCalledTimes(1);
    receive(9);
    expect(service.isMuted).toBe(true);
    receive(3); receive(3);
    await flush();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0][0].body.conversationId).toBe('a');
    expect(service.isMuted).toBe(false);
    expect(states()).toEqual([[6, 0], [3, 0], [4, 0]]);
  });

  it('preserves an active muted call when rejecting another incoming call', async () => {
    await service.connect();
    await service.outgoingCall({ conversationId: 'a' });
    await service.setMute(true);
    await service.incomingCall({ conversationId: 'b' });
    receive(9);
    await service.rejectCall('b');
    expect(service.isMuted).toBe(true);
    expect(states()).toEqual([[6, 2], [3, 0], [4, 1]]);
    await service.rejectCall('unknown');
    await service.endCall('a');
    expect(service.isMuted).toBe(false);
  });

  it('keeps remaining calls off-hook, rings pending calls and updates hold state', async () => {
    await service.connect();
    await service.answerCall('a');
    await service.answerCall('b');
    const beforeHold = reports().length;
    await service.setHold('unknown', true);
    await service.setHold('a', true);
    expect(reports()).toHaveLength(beforeHold);
    await service.setHold('b', true);
    expect(reports()).toHaveLength(beforeHold);
    await service.endCall('b');
    expect(states()).toEqual([[6, 2], [3, 0], [4, 0]]);
    await service.setHold('a', false);
    await service.incomingCall({ conversationId: 'c' });
    await service.endCall('a');
    expect(states()).toEqual([[6, 0], [3, 1], [4, 0]]);
    await service.endCall('c');
    await service.endAllCalls();
  });

  it('ignores unrelated connection events and restores current state after reconnect', async () => {
    await service.connect();
    await service.answerCall('a');
    await service.setMute(true);
    const connect = listeners.connect;
    const disconnect = listeners.disconnect;
    disconnect({ device: {} });
    connect({ device: { vendorId: 1 } });
    expect(service.isConnected).toBe(true);
    disconnect({ device });
    expect(service.isConnected).toBe(false);
    device.opened = false;
    connect({ device });
    await flush();
    expect(service.isConnected).toBe(true);
    expect(states()).toEqual([[6, 2], [3, 0], [4, 1]]);
  });

  it('cancels a connection during lookup and device open', async () => {
    const lookup = deferred();
    hid.getDevices.mockImplementationOnce(async () => { await lookup.promise; return [device]; });
    const connecting = service.connect();
    await service.disconnect();
    lookup.resolve();
    await connecting;
    expect(device.open).not.toHaveBeenCalled();
    const opening = deferred();
    device.open.mockImplementationOnce(async () => { await opening.promise; device.opened = true; });
    const second = service.connect();
    await flush();
    await service.disconnect();
    opening.resolve();
    await second;
    expect(device.close).toHaveBeenCalledTimes(1);
    expect(service.isConnected).toBe(false);
  });

  it('cleans up failed initialization and still clears status if close fails', async () => {
    device.sendReport.mockRejectedValueOnce(new Error('write'));
    await expect(service.connect()).rejects.toThrow('write');
    expect(service.isConnected).toBe(false);
    await service.connect();
    device.close.mockRejectedValueOnce(new Error('close'));
    await expect(service.disconnect()).rejects.toThrow('close');
    expect(service.isConnected).toBe(false);
    expect(service.deviceInfo).toBeNull();
  });

  it('discards a picker result or failure after switching away from the adapter', async () => {
    hid.getDevices.mockResolvedValue([]);
    const request = jest.fn();
    service.on('webHidPermissionRequested', request);
    await service.connect();
    const picker = deferred();
    hid.requestDevice.mockImplementationOnce(async () => { await picker.promise; return [device]; });
    const choosing = request.mock.calls[0][0].body.callback();
    await service.disconnect();
    picker.resolve();
    await choosing;
    expect(device.open).not.toHaveBeenCalled();
    await service.connect();
    hid.requestDevice.mockImplementationOnce(async () => { await picker.promise; throw new Error('stale picker'); });
    const failing = request.mock.calls[1][0].body.callback();
    await service.disconnect();
    await expect(failing).rejects.toThrow('stale picker');
    expect(service.isConnecting).toBe(false);
  });

  it('does not close a device already adopted by a newer connection', async () => {
    const opening = deferred();
    device.open.mockImplementationOnce(async () => { await opening.promise; });
    const old = service.connect();
    await flush();
    device.opened = true;
    await service.connect();
    opening.resolve();
    await old;
    expect(device.close).not.toHaveBeenCalled();
    expect(service.isConnected).toBe(true);
  });

  it('cancels initialization and queued output when disconnected', async () => {
    const writing = deferred();
    device.sendReport.mockImplementationOnce(() => writing.promise);
    const connecting = service.connect();
    await flush();
    const queued = service.setMute(true);
    const queuedFailure = expect(queued).rejects.toThrow('disconnected');
    const disconnecting = service.disconnect();
    writing.resolve();
    await Promise.all([connecting, disconnecting, queuedFailure]);
    expect(service.isConnected).toBe(false);
    expect(device.addEventListener).not.toHaveBeenCalled();
    await expect(service.setMute(true)).rejects.toThrow('disconnected');
  });

  it('does not let a superseded initialization failure disconnect its replacement', async () => {
    const writing = deferred();
    device.sendReport.mockImplementationOnce(async () => { await writing.promise; throw new Error('old write'); });
    const old = service.connect();
    const oldFailure = expect(old).rejects.toThrow('old write');
    await flush();
    const replacement = service.connect();
    await flush();
    writing.resolve();
    await Promise.all([oldFailure, replacement]);
    expect(service.isConnected).toBe(true);
    expect(device.close).not.toHaveBeenCalled();
  });

  it('logs automatic reconnect errors', async () => {
    await service.connect();
    hid.getDevices.mockRejectedValueOnce(new Error('reconnect'));
    listeners.connect({ device });
    await flush();
    expect(logger.error).toHaveBeenCalledWith(new Error('reconnect'));
  });

  it('does not emit a stale answer after a call ends or the device disconnects', async () => {
    await service.connect();
    const answer = jest.fn();
    service.on('deviceAnsweredCall', answer);
    await service.incomingCall({ conversationId: 'a' });
    const writing = deferred();
    device.sendReport.mockImplementationOnce(() => writing.promise);
    receive(3);
    await flush();
    const ending = service.endAllCalls();
    writing.resolve();
    await ending;
    await flush();
    expect(answer).not.toHaveBeenCalled();
    await service.incomingCall({ conversationId: 'b' });
    const secondWrite = deferred();
    device.sendReport.mockImplementationOnce(() => secondWrite.promise);
    receive(3);
    await flush();
    const disconnecting = service.disconnect();
    secondWrite.resolve();
    await disconnecting;
    await flush();
    expect(answer).not.toHaveBeenCalled();
  });

  it('allows retry after a hardware answer write fails', async () => {
    await service.connect();
    await service.incomingCall({ conversationId: 'a' });
    const answer = jest.fn();
    service.on('deviceAnsweredCall', answer);
    device.sendReport.mockRejectedValueOnce(new Error('answer write'));
    receive(3);
    await flush();
    expect(answer).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(new Error('answer write'));
    receive(3);
    await flush();
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it('does not restore failed answer state over a newer call update', async () => {
    await service.connect();
    await service.incomingCall({ conversationId: 'a' });
    const writing = deferred();
    device.sendReport.mockImplementationOnce(async () => { await writing.promise; throw new Error('answer write'); });
    const answering = service.answerCall('a');
    const failed = expect(answering).rejects.toThrow('answer write');
    await flush();
    const ending = service.endAllCalls();
    writing.resolve();
    await Promise.all([failed, ending]);
    const answer = jest.fn();
    service.on('deviceAnsweredCall', answer);
    receive(3);
    await flush();
    expect(answer).not.toHaveBeenCalled();
    expect(states()).toEqual([[6, 0], [3, 0], [4, 0]]);
  });

  it('keeps output batches ordered and ignores transient mute resets during synchronization', async () => {
    await service.connect();
    await service.answerCall('a');
    await service.setMute(true);
    const mute = jest.fn();
    service.on('deviceMuteStatusChanged', mute);
    await service.incomingCall({ conversationId: 'b' });
    device.sendReport.mockImplementationOnce(async () => { receive(1); });
    await service.rejectCall('b');
    expect(mute).not.toHaveBeenCalled();
    const setting = service.setMute(false);
    const holding = service.setHold('a', true);
    const syncing = service.rejectCall('unknown');
    await Promise.all([setting, holding, syncing]);
    expect(states()).toEqual([[6, 2], [3, 0], [4, 0]]);
    await service.incomingCall({ conversationId: 'c' });
    await service.answerCall('c');
    expect(service.isMuted).toBe(false);
  });

  it('waits for cleanup before reconnecting and coalesces simultaneous disconnects', async () => {
    await service.connect();
    const closing = deferred();
    device.close.mockImplementationOnce(async () => { await closing.promise; device.opened = false; });
    const first = service.disconnect();
    const second = service.disconnect();
    await flush();
    const reconnecting = service.connect();
    expect(hid.getDevices).toHaveBeenCalledTimes(1);
    closing.resolve();
    await Promise.all([first, second, reconnecting]);
    expect(device.close).toHaveBeenCalledTimes(1);
    expect(device.open).toHaveBeenCalledTimes(2);
    expect(service.isConnected).toBe(true);
    expect(service.isDeviceAttached).toBe(true);
  });

  it('connects and controls calls when the device rejects the advertised hold report', async () => {
    device.sendReport.mockImplementation(async (reportId: number) => {
      if (reportId === 5) throw new DOMException('Failed to write the report.', 'NotAllowedError');
    });
    await service.connect();
    expect(service.isConnected).toBe(true);
    await service.incomingCall({ conversationId: 'a' });
    await service.answerCall('a');
    await service.setMute(true);
    await service.setHold('a', true);
    await service.setHold('a', false);
    await service.endCall('a');
    await service.disconnect();
    expect(reports().every(report => report[0] !== 5)).toBe(true);
    expect(service.isConnected).toBe(false);
  });
});
