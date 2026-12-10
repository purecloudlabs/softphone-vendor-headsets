import JabraService from './jabra';
import DeviceInfo from '../../../types/device-info';
import { Observable, Subject, BehaviorSubject } from 'rxjs';
import {
  ErrorType,
  ICallControlSignal,
  IDevice,
} from '@gnaudio/jabra-js';
import { BroadcastChannel } from 'broadcast-channel';
import 'regenerator-runtime';
import { MockJabraSdk } from './mock-jabra-sdk';
import decorateCefClient from '../../../../decorate-cef-client';
import * as utils from '../../../utils';

jest.mock('broadcast-channel');

const flushPromises = () => Promise.resolve();

const exceptionWithType = (message, type) => {
  const error = new Error();
  error.message = message;
  (error as any).type = type;
  return error;
};

const createMockCallControl = (deviceSignalsObservable: Observable<ICallControlSignal>) => {
  return {
    device: jest.fn(),
    onDisconnect: jest.fn(),
    deviceSignals: deviceSignalsObservable,
    takeCallLock: jest.fn().mockResolvedValue(null),
    releaseCallLock: jest.fn(),
    offHook: jest.fn(),
    ring: jest.fn(),
    mute: jest.fn(),
    hold: jest.fn(),
  };
};

const mockDevice1 = {
  id: 123 as any,
  name: 'Test Label 123',
  vendorId: 2830,
  productId: 3648,
  serialNumber: '123456789'
};

const mockDevice2 = {
  id: 456 as any,
  name: 'Test Label 456',
  vendorId: 2831,
  productId: 3649,
  serialNumber: '1234567891'
};

const initializeSdk = async (subject?: Subject<IDevice[]>) => {
  if (!subject) {
    const deviceList = [
      mockDevice1
    ] as IDevice[];
    subject = new BehaviorSubject(deviceList);
  }
  return new MockJabraSdk(subject);
};

describe('JabraService', () => {
  let jabraService: JabraService;
  let hostedContext;
  (window.navigator as any) = { ...(window.navigator as any), hid: {
    getDevices: jest.fn().mockResolvedValue([])
  } };
  Object.defineProperty(window.navigator, 'locks', { get: () => ({}) });
  (window as any).BroadcastChannel = BroadcastChannel;

  beforeEach(() => {
    (window as any)._HostedContextFunctions = {
      register: jest.fn().mockReturnValue({ supportsJabra: true }),
      sendEventToDesktop: jest.fn()
    };
    hostedContext = decorateCefClient();
    jabraService = JabraService.getInstance({ logger: console, createNew: true, hostedContext });
    jabraService.initializeJabraSdk = initializeSdk as any;
  });

  describe('instantiation', () => {
    it('should be a singleton', () => {
      const hostedContext2 = decorateCefClient();
      const jabraService2 = JabraService.getInstance({ logger: console, hostedContext: hostedContext2 });

      expect(jabraService).not.toBeFalsy();
      expect(jabraService2).not.toBeFalsy();
      expect(jabraService).toBe(jabraService2);
    });

    it('should have the correct vendorName', () => {
      expect(jabraService.vendorName).toEqual('Jabra');
    });
  });

  describe('various functions', () => {
    it('deviceLabelMatchesVendor', () => {
      let result;
      result = jabraService.deviceLabelMatchesVendor('Test Jabra Label');
      expect(result).toBe(true);

      result = jabraService.deviceLabelMatchesVendor('Something totally different');
      expect(result).toBe(false);
    });

    it('resets the state', () => {
      const setMuteSpy = jest.spyOn(jabraService, 'setMute');
      const setHoldSpy = jest.spyOn(jabraService, 'setHold');
      jabraService.resetState();
      expect(setMuteSpy).toHaveBeenCalledWith(false);
      expect(setHoldSpy).toHaveBeenCalledWith(null, false);
    });
  });

  describe('initial connection', () => {
    it('should use existing jabraSdk and connect', async () => {
      jabraService.jabraSdk = await initializeSdk() as any;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService.callControlFactory = {
        createCallControl: async () => {
          return callControl;
        }
      } as any;

      const testLabel = 'test label 123';

      const initSdkSpy = jabraService['initializeJabraSdk'] = jest.fn();
      await jabraService.connect(testLabel);
      expect(initSdkSpy).not.toHaveBeenCalled();
      expect(jabraService.isConnected).toBe(true);
      expect(jabraService.isConnecting).toBe(false);
    });

    it('should init jabra sdk and connect', async () => {
      const processEventsSpy = jest.spyOn(jabraService, '_processEvents');
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      const callControlFactorySpy = jest
        .spyOn(jabraService, 'createCallControlFactory')
        .mockReturnValue({
          createCallControl: async () => {
            return callControl;
          },
        } as any);
      const testLabel = 'test label 123';

      await jabraService.connect(testLabel);
      expect(callControlFactorySpy).toHaveBeenCalled();
      expect(processEventsSpy).toHaveBeenCalledWith(callControl);
      expect(jabraService.isConnected).toBe(true);
      expect(jabraService.isConnecting).toBe(false);
    });

    it('should do nothing if trying to connect', async () => {
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');
      jabraService.isConnecting = true;

      await jabraService.connect('someDevice');

      expect(statusChangeSpy).not.toHaveBeenCalled();
    });

    it('should connect with previouslyConnectedDevice', async () => {
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');
      jest.spyOn(jabraService, 'getPreviouslyConnectedDevice').mockResolvedValue(mockDevice2 as any);
      jest.spyOn(jabraService, 'deviceHasPermissions').mockResolvedValue(true);

      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      jest
        .spyOn(jabraService, 'createCallControlFactory')
        .mockReturnValue({
          createCallControl: async () => {
            return callControl;
          },
        } as any);


      await jabraService.connect(mockDevice2.name);
      expect(statusChangeSpy).toHaveBeenCalledWith({ isConnected: true, isConnecting: false });
    });

    it('should attempt to connect with previouslyConnectedDevice but timeout', async () => {
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');
      const resetHeadsetSpy = jest.spyOn(jabraService, 'resetHeadsetState');
      const processEventsSpy = jest.spyOn(jabraService, '_processEvents');
      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      jest
        .spyOn(jabraService, 'createCallControlFactory')
        .mockReturnValue({
          createCallControl: async () => {
            return callControl;
          },
        } as any);
      jest.useFakeTimers();
      jest.spyOn(jabraService,'deviceHasPermissions').mockResolvedValue(true);
      await jabraService.connect(mockDevice2.name);

      await flushPromises();

      jest.advanceTimersByTime(15005);

      expect(statusChangeSpy).toHaveBeenCalledWith({ isConnected: false, isConnecting: false });
      expect(resetHeadsetSpy).not.toHaveBeenCalled();
      expect(processEventsSpy).not.toHaveBeenCalled();
    });

    it('should connect with webhidRequest', async () => {
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');
      jest.spyOn(jabraService, 'getPreviouslyConnectedDevice').mockResolvedValue(null);
      const webhidSpy = jest.spyOn(jabraService, 'getDeviceFromWebhid').mockResolvedValue(mockDevice2 as any);

      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      jest
        .spyOn(jabraService, 'createCallControlFactory')
        .mockReturnValue({
          createCallControl: async () => {
            return callControl;
          },
        } as any);

      await jabraService.connect(mockDevice2.name);
      expect(webhidSpy).toHaveBeenCalled();
      expect(statusChangeSpy).toHaveBeenCalledWith({ isConnected: true, isConnecting: false });
    });

    it('should fail to connect and set statuses accordingly', async () => {
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');
      jest.spyOn(jabraService, 'getPreviouslyConnectedDevice').mockResolvedValue(null);
      const callControlSpy = jest.fn();
      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      jest
        .spyOn(jabraService, 'createCallControlFactory')
        .mockReturnValue({
          createCallControl: callControl
        } as any);

      const webhidSpy = jest.spyOn(jabraService, 'getDeviceFromWebhid').mockRejectedValue({});

      await jabraService.connect(mockDevice2.name);
      expect(webhidSpy).toHaveBeenCalled();
      expect(callControlSpy).not.toHaveBeenCalled();
      expect(statusChangeSpy).lastCalledWith({ isConnected: false, isConnecting: false });
    });
  });

  describe('connect racing with disconnect', () => {
    const deferred = <T>() => {
      let resolve: (v: T) => void;
      let reject: (e: any) => void;
      const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    };

    it('should init jabra sdk once when reconnecting while init is pending', async () => {
      const sdk = await initializeSdk();
      const init = deferred<any>();
      const initSpy = jabraService.initializeJabraSdk = jest.fn().mockReturnValue(init.promise);
      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      jest.spyOn(jabraService, 'createCallControlFactory').mockReturnValue({
        createCallControl: async () => callControl,
      } as any);
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');

      const first = jabraService.connect('test label 123');
      await jabraService.disconnect();
      const second = jabraService.connect('test label 123');
      init.resolve(sdk);
      await Promise.all([first, second]);

      expect(initSpy).toHaveBeenCalledTimes(1);
      expect(jabraService.jabraSdk).toBe(sdk);
      expect(jabraService.isConnected).toBe(true);
      expect(jabraService.isConnecting).toBe(false);
      expect(statusChangeSpy.mock.calls.filter(([s]) => s.isConnected)).toHaveLength(1);
    });

    it('should not complete a connect that was superseded by disconnect', async () => {
      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      const created = deferred<any>();
      const reached = deferred<void>();
      jest.spyOn(jabraService, 'createCallControlFactory').mockReturnValue({
        createCallControl: () => { reached.resolve(); return created.promise; },
      } as any);
      const processEventsSpy = jest.spyOn(jabraService, '_processEvents');
      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');

      const connecting = jabraService.connect('test label 123');
      await reached.promise;
      await jabraService.disconnect();
      created.resolve(callControl);
      await connecting;

      expect(jabraService.callControl).toBeUndefined();
      expect(processEventsSpy).not.toHaveBeenCalled();
      expect(statusChangeSpy).not.toHaveBeenCalledWith({ isConnected: true, isConnecting: false });
      expect(jabraService.isConnected).toBe(false);
      expect(jabraService.isConnecting).toBe(false);
    });

    it('should not let a superseded connect override the state of a newer one', async () => {
      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      const staleDevice = deferred<any>();
      const reached = deferred<void>();
      jest.spyOn(jabraService, 'createCallControlFactory').mockReturnValue({
        createCallControl: async () => callControl,
      } as any);
      jest.spyOn(jabraService, 'getDeviceFromWebhid')
        .mockImplementationOnce(() => { reached.resolve(); return staleDevice.promise; })
        .mockResolvedValueOnce(mockDevice1 as any);

      const statusChangeSpy = jest.spyOn(jabraService, 'changeConnectionStatus');
      const processEventsSpy = jest.spyOn(jabraService, '_processEvents');
      const first = jabraService.connect('test label 123');
      await reached.promise;
      await jabraService.disconnect();
      await jabraService.connect('test label 123');
      expect(jabraService.isConnected).toBe(true);
      const statusCallsAfterNewer = statusChangeSpy.mock.calls.length;
      const processCallsAfterNewer = processEventsSpy.mock.calls.length;
      staleDevice.resolve(mockDevice1);
      await first;
      expect(statusChangeSpy).toHaveBeenCalledTimes(statusCallsAfterNewer);
      expect(processEventsSpy).toHaveBeenCalledTimes(processCallsAfterNewer);
      expect(jabraService.isConnected).toBe(true);
      expect(jabraService.isConnecting).toBe(false);
    });

    it('should not let a superseded connect reset or replace the newer connect control', async () => {
      const signals = new Subject<ICallControlSignal>().asObservable();
      const staleControl = createMockCallControl(signals);
      const newerControl = createMockCallControl(signals);
      const lock = deferred<any>();
      const reached = deferred<void>();
      staleControl.takeCallLock.mockImplementation(() => { reached.resolve(); return lock.promise; });
      const createCallControl = jest.fn()
        .mockResolvedValueOnce(staleControl)
        .mockResolvedValueOnce(newerControl);
      jest.spyOn(jabraService, 'createCallControlFactory').mockReturnValue({ createCallControl } as any);
      jest.spyOn(jabraService, 'getDeviceFromWebhid').mockResolvedValue(mockDevice1 as any);
      const assigned: any[] = [];
      let current: any;
      Object.defineProperty(jabraService, 'callControl', {
        configurable: true,
        get: () => current,
        set: (v) => { current = v; assigned.push(v); },
      });

      const first = jabraService.connect('test label 123');
      await reached.promise;
      await jabraService.disconnect();
      await jabraService.connect('test label 123');
      newerControl.takeCallLock.mockClear();
      newerControl.hold.mockClear();
      newerControl.mute.mockClear();
      newerControl.offHook.mockClear();
      lock.resolve(null);
      await first;

      expect(jabraService.callControl).toBe(newerControl);
      expect(assigned).not.toContain(staleControl);
      expect(staleControl.hold).toHaveBeenCalledWith(false);
      expect(staleControl.releaseCallLock).toHaveBeenCalled();
      expect(newerControl.takeCallLock).not.toHaveBeenCalled();
      expect(newerControl.hold).not.toHaveBeenCalled();
      expect(newerControl.mute).not.toHaveBeenCalled();
      expect(newerControl.offHook).not.toHaveBeenCalled();
    });

    it('should retry init on the next connect after init rejects', async () => {
      const sdk = await initializeSdk();
      const initSpy = jabraService.initializeJabraSdk = jest.fn()
        .mockRejectedValueOnce(new Error('init failed'))
        .mockResolvedValueOnce(sdk);
      const callControl = createMockCallControl(new Subject<ICallControlSignal>().asObservable());
      jest.spyOn(jabraService, 'createCallControlFactory').mockReturnValue({
        createCallControl: async () => callControl,
      } as any);

      await expect(jabraService.connect('test label 123')).rejects.toThrow('init failed');
      expect(jabraService.isConnecting).toBe(false);

      await jabraService.connect('test label 123');
      expect(initSpy).toHaveBeenCalledTimes(2);
      expect(jabraService.jabraSdk).toBe(sdk);
      expect(jabraService.isConnected).toBe(true);
    });
  });

  describe('processEvents', () => {
    it('ignores offhook events when there is an active and pending call', async () => {
      jabraService.callLock = true;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService.activeConversationId = 'activeCid';
      jabraService.pendingConversationId = 'pendingCid';
      jabraService._processEvents(callControl as any);

      deviceSignalsSubject.next({ type: 32, value: true } as any);
      expect(callControl.offHook).not.toHaveBeenCalled();
      expect(callControl.ring).not.toHaveBeenCalled();

      deviceSignalsSubject.next({ type: 32, value: false } as any);
      expect(callControl.offHook).not.toHaveBeenCalled();
      expect(callControl.ring).not.toHaveBeenCalled();
    });

    it('properly handles answer call events passed in from headset', async () => {
      jabraService.callLock = true;
      const deviceAnsweredCallSpy = jest.spyOn(jabraService, 'deviceAnsweredCall'); // const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      deviceSignalsSubject.next({ type: 32, value: true } as any);
      expect(callControl.offHook).toHaveBeenCalledWith(true);
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(deviceAnsweredCallSpy).toHaveBeenCalled();
    });

    it('offhook should not call deviceAnsweredCall if outboundCall', () => {
      jabraService.pendingConversationIsOutbound = true;
      jabraService.callLock = true;
      const deviceAnsweredCallSpy = jest.spyOn(jabraService, 'deviceAnsweredCall');
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      deviceSignalsSubject.next({ type: 32, value: true } as any);
      expect(callControl.offHook).toHaveBeenCalledWith(true);
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(deviceAnsweredCallSpy).not.toHaveBeenCalled();
    });

    it('properly handles end call events passed in from headset with a successful callLock release', async () => {
      jabraService.callLock = true;
      const deviceEndedCallSpy = jest.spyOn(jabraService, 'deviceEndedCall');
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      deviceSignalsSubject.next({ type: 32, value: false } as any);
      expect(callControl.mute).toHaveBeenCalledWith(false);
      expect(callControl.hold).toHaveBeenCalledWith(false);
      expect(callControl.offHook).toHaveBeenCalledWith(false);
      expect(deviceEndedCallSpy).toHaveBeenCalled();
      expect(await callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
    });

    it('properly handles end call events passed in from headset with a failed callLock release', async () => {
      jabraService.callLock = true;
      const deviceEndedCallSpy = jest.spyOn(jabraService, 'deviceEndedCall');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      const exceptionWithType = (message, type) => {
        const error = new Error();
        error.message = message;
        (error as any).type = type;
        return error;
      };

      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to release the call lock, but it is not held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });

      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      deviceSignalsSubject.next({ type: 32, value: false } as any);
      expect(callControl.mute).toHaveBeenCalledWith(false);
      expect(callControl.hold).toHaveBeenCalledWith(false);
      expect(callControl.offHook).toHaveBeenCalledWith(false);
      expect(deviceEndedCallSpy).toHaveBeenCalled();
      expect(await callControl.releaseCallLock).toHaveBeenCalled();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to release the call lock, but it is not held!'
      );
    });

    it('properly logs an error that is not related to call lock during end call flow', async () => {
      jabraService.callLock = true;
      const deviceEndedCallSpy = jest.spyOn(jabraService, 'deviceEndedCall');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      const exceptionWithType = (message, type) => {
        const error = new Error();
        error.message = message;
        (error as any).type = type;
        return error;
      };

      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType('Something went terribly wrong', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      deviceSignalsSubject.next({ type: 32, value: false } as any);
      expect(callControl.mute).toHaveBeenCalledWith(false);
      expect(callControl.hold).toHaveBeenCalledWith(false);
      expect(callControl.offHook).toHaveBeenCalledWith(false);
      expect(deviceEndedCallSpy).toHaveBeenCalled();
      expect(await callControl.releaseCallLock).toHaveBeenCalled();
      expect(errorLoggerSpy).toHaveBeenCalledWith(
        ErrorType.UNEXPECTED_ERROR,
        'Something went terribly wrong'
      );
    });

    it('properly handles hold call events passed in from headset', async () => {
      jabraService.callLock = true;
      const deviceHoldStatusChangedSpy = jest.spyOn(jabraService, 'deviceHoldStatusChanged');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);
      jabraService.activeConversationId = 'myConvo5521';

      deviceSignalsSubject.next({ type: 33, value: true } as any);
      expect(jabraService.isHeld).toBe(true);
      expect(callControl.hold).toHaveBeenCalledWith(true);
      expect(deviceHoldStatusChangedSpy).toHaveBeenCalledWith({
        holdRequested: true,
        code: 33,
        name: 'OnHold',
        conversationId: jabraService.activeConversationId
      });

      deviceSignalsSubject.next({ type: 35, value: true } as any);
      expect(jabraService.isHeld).toBe(false);
      expect(callControl.hold).toHaveBeenCalledWith(false);
      expect(deviceHoldStatusChangedSpy).toHaveBeenCalledWith({
        holdRequested: false,
        code: 35,
        name: 'ResumeCall',
        conversationId: jabraService.activeConversationId
      });
    });

    it('properly handles mute call events passed in from headset', async () => {
      jabraService.callLock = true;
      const deviceMuteChangedSpy = jest.spyOn(jabraService, 'deviceMuteChanged');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);
      jabraService.activeConversationId = 'myConvo555521';

      deviceSignalsSubject.next({ type: 47, value: true } as any);
      expect(jabraService.isMuted).toBe(true);
      expect(callControl.mute).toHaveBeenCalledWith(true);
      expect(deviceMuteChangedSpy).toHaveBeenCalledWith({
        isMuted: true,
        code: 47,
        name: 'CallMuted',
        conversationId: jabraService.activeConversationId
      });

      deviceSignalsSubject.next({ type: 47, value: true } as any);
      expect(jabraService.isMuted).toBe(false);
      expect(callControl.mute).toHaveBeenCalledWith(false);
      expect(deviceMuteChangedSpy).toHaveBeenCalledWith({
        isMuted: false,
        code: 47,
        name: 'CallUnmuted',
        conversationId: jabraService.activeConversationId
      });
    });

    it('properly handles reject call events passed in from headset with a successful callLock release', async () => {
      jabraService.callLock = true;
      const conversationId = 'convoId1234';
      jabraService.pendingConversationId = conversationId;

      const deviceRejectedCallSpy = jest.spyOn(jabraService, 'deviceRejectedCall');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      deviceSignalsSubject.next({ type: 65533, value: true } as any);
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(deviceRejectedCallSpy).toHaveBeenCalledWith({ conversationId, name: 'REJECT_CALL' });
      expect(await callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
    });

    it('should only clean up if no active call', async () => {
      jabraService.callLock = true;
      const conversationId = 'convoId1234';
      jabraService.pendingConversationId = conversationId;
      jabraService.activeConversationId = 'active id';

      const deviceRejectedCallSpy = jest.spyOn(jabraService, 'deviceRejectedCall');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      deviceSignalsSubject.next({ type: 65533, value: true } as any);
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(deviceRejectedCallSpy).toHaveBeenCalledWith({ conversationId, name: 'REJECT_CALL' });
      expect(callControl.releaseCallLock).not.toHaveBeenCalled();
      expect(jabraService.callLock).toBe(true);
    });

    it('properly handles reject call events passed in from headset with a failed callLock release', async () => {
      jabraService.callLock = true;
      const conversationId = 'convoId124234';
      jabraService.pendingConversationId = conversationId;

      const deviceRejectedCallSpy = jest.spyOn(jabraService, 'deviceRejectedCall');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      const exceptionWithType = (message, type) => {
        const error = new Error();
        error.message = message;
        (error as any).type = type;
        return error;
      };

      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to release the call lock, but it is not held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });

      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      deviceSignalsSubject.next({ type: 65533, value: true } as any);
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(deviceRejectedCallSpy).toHaveBeenCalledWith({ conversationId, name: 'REJECT_CALL' });
      expect(await callControl.releaseCallLock).toHaveBeenCalled();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to release the call lock, but it is not held!'
      );
    });

    it('properly logs an error that is not related to call lock during reject call flow', async () => {
      jabraService.callLock = true;
      const conversationId = 'convoId1524';
      jabraService.pendingConversationId = conversationId;

      const deviceRejectedCallSpy = jest.spyOn(jabraService, 'deviceRejectedCall');

      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      const exceptionWithType = (message, type) => {
        const error = new Error();
        error.message = message;
        (error as any).type = type;
        return error;
      };

      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType('Something went terribly wrong', ErrorType.UNEXPECTED_ERROR);
      });

      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      deviceSignalsSubject.next({ type: 65533, value: true } as any);
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(deviceRejectedCallSpy).toHaveBeenCalledWith({ conversationId, name: 'REJECT_CALL' });
      expect(await callControl.releaseCallLock).toHaveBeenCalled();
      expect(errorLoggerSpy).toHaveBeenCalledWith(
        ErrorType.UNEXPECTED_ERROR,
        'Something went terribly wrong'
      );
    });

    it('properly logs a debug message if we do not have the callLock by the time we start the subscribing to processEvents', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService._processEvents(callControl as any);

      jabraService.callLock = false;

      const debugLoggerSpy = jest.spyOn(jabraService.logger, 'debug');
      deviceSignalsSubject.next({ type: 32, value: true } as any);
      expect(debugLoggerSpy).toHaveBeenCalledWith(
        'Currently not in possession of the Call Lock; Cannot react to Device Actions'
      );
    });
  });

  describe('setMute', () => {
    it('properly sends the event to the headset and updates the state', async () => {
      jabraService.callLock = true;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.setMute(true);
      expect(jabraService.isMuted).toBe(true);
      expect(callControl.mute).toHaveBeenCalledWith(true);

      jabraService.setMute(false);
      expect(jabraService.isMuted).toBe(false);
      expect(callControl.mute).toHaveBeenCalledWith(false);
    });

    it('does not do anything if we dont own the callLock', () => {
      jabraService.callLock = false;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      const muteResult = jabraService.setMute(true);
      expect(jabraService.isMuted).toBe(false);
      expect(callControl.mute).not.toHaveBeenCalled();
      expect(muteResult).resolves.toBe(undefined);
    });
  });

  describe('setHold', () => {
    it('properly sends the event to the headset and updates the state', () => {
      jabraService.callLock = true;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.setHold('123', true);
      expect(jabraService.isHeld).toBe(true);
      expect(callControl.hold).toHaveBeenCalledWith(true);

      jabraService.setHold('123', false);
      expect(jabraService.isHeld).toBe(false);
      expect(callControl.hold).toHaveBeenCalledWith(false);
    });
    
    it('does not do anything if we dont own the callLock', () => {
      jabraService.callLock = false;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      const holdResult = jabraService.setHold('123', true);
      expect(jabraService.isHeld).toBe(false);
      expect(callControl.hold).not.toHaveBeenCalled();
      expect(holdResult).resolves.toBe(undefined);
    });
  });

  describe('disconnect', () => {
    it('resets two connected flags after disconnecting', async () => {
      jabraService.isConnected = true;
      jabraService.isConnecting = true;
      const unsubscribeSpy = jest.fn();
      jabraService['headsetEventSubscription'] = {
        unsubscribe: unsubscribeSpy
      } as any;
      await jabraService.disconnect();
      expect(unsubscribeSpy).toHaveBeenCalled();
      expect(jabraService.isConnecting).toBe(false);
      expect(jabraService.isConnected).toBe(false);
    });

    it('should only change connection status if connecting or connected', async () => {
      const connectionSpy = jabraService['changeConnectionStatus'] = jest.fn();
      jabraService.isConnected = false;
      jabraService.isConnecting = false;
      jabraService['headsetEventSubscription'] = {
        unsubscribe: jest.fn()
      } as any;
      await jabraService.disconnect();

      expect(connectionSpy).not.toHaveBeenCalled();

      jabraService.isConnected = true;
      await jabraService.disconnect();
      expect(connectionSpy).toHaveBeenCalled();

      jabraService.isConnected = false;
      jabraService.isConnecting = false;
      await jabraService.disconnect();
      expect(connectionSpy).toHaveBeenCalled();
    });

    it('should release the callLock if it is currently held before properly disconnecting', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      const connectionSpy = jabraService['changeConnectionStatus'] = jest.fn();
      jabraService['headsetEventSubscription'] = {
        unsubscribe: jest.fn()
      } as any;
      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.callLock = true;
      jabraService.isConnected = true;
      await jabraService.disconnect();

      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(connectionSpy).toHaveBeenCalled();
    });

    it('should properly handle errors while attempting to release callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      const connectionSpy = jabraService['changeConnectionStatus'] = jest.fn();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.callLock = true;
      jabraService.isConnected = true;

      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to release the call lock, but it is not held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.disconnect();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to release the call lock, but it is not held!'
      );
      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(connectionSpy).toHaveBeenCalled();
    });

    it('should properly handle errors while attempting to release callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      const connectionSpy = jabraService['changeConnectionStatus'] = jest.fn();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.callLock = true;
      jabraService.isConnected = true;

      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType('Something much worse', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.disconnect();
      expect(errorLoggerSpy).toHaveBeenCalledWith(
        ErrorType.UNEXPECTED_ERROR,
        'Something much worse'
      );
      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(connectionSpy).toHaveBeenCalled();
    });

    it('should nullify activeConversationId if one exists upon disconnect', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      const connectionSpy = jabraService['changeConnectionStatus'] = jest.fn();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.callLock = true;
      jabraService.isConnected = true;
      jabraService.activeConversationId = 'testId123';

      await jabraService.disconnect();

      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(connectionSpy).toHaveBeenCalled();
      expect(jabraService.activeConversationId).toBeNull();
    });
  });

  describe('answerCall', () => {
    it('sends answer call event to headset', () => {
      jabraService.callLock = true;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      jabraService.answerCall('1234');
      expect(callControl.offHook).toHaveBeenCalledWith(true);
    });

    it('does not do anything if we dont own the callLock', () => {
      jabraService.callLock = false;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      const answerCallResult = jabraService.answerCall('1234');
      expect(callControl.offHook).not.toHaveBeenCalled();
      expect(answerCallResult).resolves.toBe(undefined);
    });

    it ('answerCall, autoAnswer on', async () => {
      jabraService.callLock = false;
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      callControl.takeCallLock.mockResolvedValue(true);

      jabraService.callControl = callControl as any;
      await jabraService.answerCall('1234', true);
      expect(jabraService.pendingConversationId).toBe('1234');
      expect(jabraService.callLock).toBe(true);
      expect(callControl.offHook).toHaveBeenCalledWith(true);
    });

    it('sends answer call event based on flags after already having callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      callControl.takeCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to take the call lock, but it is already held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.answerCall('456', true);
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to take the call lock, but it is already held!'
      );
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(callControl.offHook).toHaveBeenCalledWith(true);
    });

    it('handles unexpected error, unrelated to callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      callControl.takeCallLock.mockImplementation(() => {
        throw exceptionWithType('An actual error', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.answerCall('789', true);
      expect(errorLoggerSpy).toHaveBeenCalledWith(ErrorType.UNEXPECTED_ERROR, 'An actual error');
      expect(callControl.ring).not.toHaveBeenCalled();
      expect(callControl.offHook).not.toHaveBeenCalled();
    });
  });

  describe('incomingCall', () => {
    it('sends ring event based on flags after properly taking callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const callInfo = {
        conversationId: '123',
        contactName: 'Lee Moriarty',
      };
      callControl.takeCallLock.mockResolvedValue(true);
      await jabraService.incomingCall(callInfo);
      expect(jabraService.callLock).toBe(true);
      expect(callControl.ring).toHaveBeenCalledWith(true);
    });

    it('should do nothing if no calllock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      callControl.takeCallLock.mockResolvedValue(false);

      const callInfo = {
        conversationId: '123',
        contactName: 'Lee Moriarty',
      };
      await jabraService.incomingCall(callInfo);
      expect(jabraService.callLock).toBe(false);
      expect(callControl.ring).not.toHaveBeenCalled();
    });

    it('sends ring event based on flags after already having callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const callInfo = {
        conversationId: '456',
        contactName: 'Adam Cole',
      };
      callControl.takeCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to take the call lock, but it is already held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.incomingCall(callInfo);
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to take the call lock, but it is already held!'
      );
      expect(callControl.ring).toHaveBeenCalledWith(true);
    });

    it('handles unexpected error, unrelated to callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const callInfo = {
        conversationId: '789',
        contactName: 'Gene Ween',
      };
      callControl.takeCallLock.mockImplementation(() => {
        throw exceptionWithType('An actual error', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.incomingCall(callInfo);
      expect(errorLoggerSpy).toHaveBeenCalledWith(ErrorType.UNEXPECTED_ERROR, 'An actual error');
      expect(callControl.ring).not.toHaveBeenCalled();
    });
  });

  describe('outgoingCall', () => {
    it('sends offHook event after properly taking callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService.callControl = callControl as any;

      callControl.takeCallLock.mockResolvedValue(true);
      await jabraService.outgoingCall({ conversationId: 'myconvoid1' });
      expect(jabraService.callLock).toBe(true);
      expect(callControl.offHook).toHaveBeenCalledWith(true);
    });

    it('does nothing if callLock is false', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      callControl.takeCallLock.mockResolvedValue(false);
      jabraService.callControl = callControl as any;

      await jabraService.outgoingCall({ conversationId: 'myconvoid2' });
      expect(jabraService.callLock).toBe(false);
      expect(jabraService.activeConversationId).toBeFalsy();
      expect(callControl.offHook).not.toHaveBeenCalled();
    });

    it('sends ring event while already in possession of callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      callControl.takeCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to take the call lock, but it is already held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.outgoingCall({ conversationId: 'myconvoid2' });
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to take the call lock, but it is already held!'
      );
      expect(callControl.offHook).toHaveBeenCalledWith(true);
    });

    it('handles unexpected error, unrelated to callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      callControl.takeCallLock.mockImplementation(() => {
        throw exceptionWithType('An actual error', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.outgoingCall({ conversationId: 'myconvoid3' });
      expect(errorLoggerSpy).toHaveBeenCalledWith(ErrorType.UNEXPECTED_ERROR, 'An actual error');
      expect(callControl.offHook).not.toHaveBeenCalled();
    });
  });

  describe('rejectCall', () => {
    it('properly sends ring events and releases call lock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      jabraService.callLock = true;
      await jabraService.rejectCall();
      expect(callControl.ring).toHaveBeenCalledWith(false);
      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).toHaveBeenCalled();
    });

    it('prints out message if not in possession of callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;
      const resetStateSpy = jest.spyOn(jabraService, 'resetState');

      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.rejectCall();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Currently not in possession of the Call Lock; Cannot react to Device Actions'
      );
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).not.toHaveBeenCalled();
    });

    it('should not release call lock if there is another active call', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());
      jabraService.activeConversationId = 'acd';
      jabraService.callLock = true;

      jabraService.callControl = callControl as any;

      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      infoLoggerSpy.mockReset();
      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      await jabraService.rejectCall();
      expect(infoLoggerSpy).not.toHaveBeenCalled();
      expect(jabraService.callLock).toBe(true);
      expect(resetStateSpy).not.toHaveBeenCalled();
      expect(callControl.releaseCallLock).not.toHaveBeenCalled();
    });

    it('properly handles flow when in possession of callLock', () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      jabraService.callLock = true;
      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to release the call lock, but it is not held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      jabraService.rejectCall();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to release the call lock, but it is not held!'
      );
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).toHaveBeenCalled();
    });

    it('properly handles error unrelated callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      jabraService.callLock = true;
      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType('Something much worse', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.rejectCall();
      expect(errorLoggerSpy).toHaveBeenCalledWith(
        ErrorType.UNEXPECTED_ERROR,
        'Something much worse'
      );
    });
  });

  describe('endCall', () => {
    it('properly sends offHook events and releases call lock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();
      jabraService.activeConversationId = '123';

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      jabraService.callLock = true;
      await jabraService.endCall('123', false);
      expect(callControl.offHook).toHaveBeenCalledWith(false);
      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).toHaveBeenCalled();
      expect(jabraService.activeConversationId).toBeNull();
    });

    it('properly resolves if another call is already in place', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      await jabraService.endCall('123', true);
      expect(callControl.offHook).not.toHaveBeenCalled();
    });

    it('prints out message if not in possession of callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.endCall('123', false);
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Currently not in possession of the Call Lock; Cannot react to Device Actions'
      );
      expect(jabraService.callLock).toBe(false);
    });

    it('properly handles flow when in possession of callLock', () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      jabraService.callLock = true;
      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to release the call lock, but it is not held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      jabraService.endCall('123', false);
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to release the call lock, but it is not held!'
      );
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).toHaveBeenCalled();
    });

    it('properly handles error unrelated callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      jabraService.callLock = true;
      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType('Something much worse', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.endCall('123', false);
      expect(errorLoggerSpy).toHaveBeenCalledWith(
        ErrorType.UNEXPECTED_ERROR,
        'Something much worse'
      );
    });
  });

  describe('endAllCall', () => {
    it('properly sends offHook events and releases call lock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      jabraService.callLock = true;
      await jabraService.endAllCalls();
      expect(callControl.offHook).toHaveBeenCalledWith(false);
      expect(callControl.releaseCallLock).toHaveBeenCalled();
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).toHaveBeenCalled();
    });

    it('prints out message if not in possession of callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      await jabraService.endAllCalls();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Currently not in possession of the Call Lock; Cannot react to Device Actions'
      );
      expect(jabraService.callLock).toBe(false);
    });

    it('properly handles flow when in possession of callLock', () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      jabraService.callLock = true;
      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType(
          'Trying to release the call lock, but it is not held!',
          ErrorType.SDK_USAGE_ERROR
        );
      });
      const infoLoggerSpy = jest.spyOn(jabraService.logger, 'info');
      const resetStateSpy = jest.spyOn(jabraService, 'resetState');
      jabraService.endAllCalls();
      expect(infoLoggerSpy).toHaveBeenCalledWith(
        'Trying to release the call lock, but it is not held!'
      );
      expect(jabraService.callLock).toBe(false);
      expect(resetStateSpy).toHaveBeenCalled();
    });

    it('properly handles error unrelated callLock', async () => {
      const deviceSignalsSubject = new Subject<ICallControlSignal>();

      const callControl = createMockCallControl(deviceSignalsSubject.asObservable());

      jabraService.callControl = callControl as any;

      jabraService.callLock = true;
      callControl.releaseCallLock.mockImplementation(() => {
        throw exceptionWithType('Something much worse', ErrorType.UNEXPECTED_ERROR);
      });
      const errorLoggerSpy = jest.spyOn(jabraService.logger, 'error');
      await jabraService.endAllCalls();
      expect(errorLoggerSpy).toHaveBeenCalledWith(
        ErrorType.UNEXPECTED_ERROR,
        'Something much worse'
      );
    });
  });

  describe('deviceInfo', () => {
    it('should return _deviceInfo', () => {
      const device: DeviceInfo = {
        ProductName: 'myJabra',
        deviceId: '123',
        attached: true,
      };
      jabraService._deviceInfo = device;

      expect(jabraService.deviceInfo).toBe(device);
    });
  });

  describe('deviceName', () => {
    it('should return the deviceName of the active device', () => {
      const device: DeviceInfo = {
        ProductName: 'myJabra',
        deviceName: 'myJabraName',
        deviceId: '123',
        attached: true,
      };
      jabraService._deviceInfo = device;

      expect(jabraService.deviceName).toBe(device.deviceName);
    });

    it('should return falsey value if no deviceInfo', () => {
      jabraService._deviceInfo = null;

      expect(jabraService.deviceName).toBeUndefined();
    });
  });

  describe('isDeviceAttached', () => {
    it('should return true if there is deviceInfo', () => {
      const device: DeviceInfo = {
        ProductName: 'myJabra',
        deviceName: 'myJabraName',
        deviceId: '123',
        attached: true,
      };
      jabraService._deviceInfo = device;
      expect(jabraService.isDeviceAttached).toEqual(true);
    });

    it('should return false if no deviceInfo', () => {
      jabraService._deviceInfo = null;
      expect(jabraService.isDeviceAttached).toEqual(false);
    });
  });

  describe('resetHeadsetStateForCall', () => {
    it('should call the rejectCall function', () => {
      const rejectSpy = jest.spyOn(jabraService, 'rejectCall');
      jabraService.resetHeadsetStateForCall();
      expect(rejectSpy).toHaveBeenCalled();
    });
  });

  describe('isSupported', () => {
    it('should return true if isCefHosted and supportsWebHid', () => {
      (window as any)._HostedContextFunctions = { get: () => true };
      jest.spyOn(utils, 'checkWebHidSupport').mockReturnValue(true);
      hostedContext._supportsWebHid = true;
      expect(jabraService.isSupported()).toBe(true);
    });

    it('should return false if isCefHosted and !supportsWebHID', () => {
      (window as any)._HostedContextFunctions = { get: () => true };
      jest.spyOn(utils, 'checkWebHidSupport').mockReturnValue(false);
      expect(jabraService.isSupported()).toBe(false);
      jest.restoreAllMocks();
    });

    it('should return true if !isCefHosted and hid', () => {
      (window as any)._HostedContextFunctions = undefined;
      expect(jabraService.isSupported()).toBe(true);
    });

    it('should return false if !isCefHosted and !hid', () => {
      (window as any)._HostedContextFunctions = undefined;
      Object.defineProperty(window.navigator, 'hid', {
        value: undefined,
        configurable: true
      });
      expect(jabraService.isSupported()).toBe(false);
      Object.defineProperty(window.navigator, 'hid', {
        get: () => ({
          getDevices: () => { return [{ productName: 'test-device' } as any]; }
        }),
        configurable: true
      });
    });

    it('should return false if allowWebHid is false', () => {
      (window as any)._HostedContextFunctions = undefined;
      jabraService.config = { ...jabraService.config, allowWebHid: false };
      expect(jabraService.isSupported()).toBe(false);
      jabraService.config = { ...jabraService.config, allowWebHid: undefined };
    });
  });

  describe('isDeviceInList', () => {
    it('should return false if device is undefined', () => {
      expect(jabraService.isDeviceInList(undefined, 'Test Label 123')).toBe(false);
    });

    it('should return false if name within device is undefined', () => {
      const testDevice = {
        type: 'Test',
        id: '123',
      };
      expect(jabraService.isDeviceInList(testDevice as any, 'Test Label 123')).toBe(false);
    });
    
    it('should return true if all expected values are present and the label matches', () => {
      const testDevice = {
        type: 'Test',
        id: '123',
        name: 'Test Label 123',
      };
      expect(jabraService.isDeviceInList(testDevice as any, 'test label 123')).toBe(true);
    });
  });

  describe('resetHeadsetState', () => {
    it('should handle reset being called without a callControl', async () => {
      await jabraService.resetHeadsetState();

      // if the above didn't blow up, we are happy
      expect(true).toBeTruthy();
    });

    it('should reset state if there is a callControl', async () => {
      const callControl = createMockCallControl(null as any);
      jabraService.callControl = callControl as any;

      await jabraService.resetHeadsetState();
      expect(callControl.hold).toHaveBeenCalledWith(false);
      expect(callControl.mute).toHaveBeenCalledWith(false);
      expect(callControl.offHook).toHaveBeenCalledWith(false);
    });
  });

  describe('getDeviceFromWebhid', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('should return matching value from deviceList', async () => {
      const sub = new BehaviorSubject([mockDevice1]);
      jabraService.jabraSdk = await initializeSdk(sub as any) as any;

      const requestSpy = jabraService.requestWebHidPermissions = jest.fn();

      const completionSpy = jest.fn();
      const devicePromise = jabraService.getDeviceFromWebhid(mockDevice2.name)
        .then((device) => {
          completionSpy();
          return device;
        });

      await flushPromises();
      expect(requestSpy).toHaveBeenCalled();
      expect(completionSpy).not.toBeCalled();

      sub.next([mockDevice1, mockDevice2]);

      const device = await devicePromise;
      expect(device).toBe(mockDevice2);
    });

    it('should timeout after 30 seconds', async () => {
      jest.useFakeTimers();

      const sub = new BehaviorSubject([mockDevice1]);
      jabraService.jabraSdk = await initializeSdk(sub as any) as any;

      const requestSpy = jabraService.requestWebHidPermissions = jest.fn();

      const devicePromise = jabraService.getDeviceFromWebhid(mockDevice2.name);

      await flushPromises();
      expect(requestSpy).toHaveBeenCalled();

      jest.advanceTimersByTime(30100);

      await expect(devicePromise).rejects.toThrow('not granted WebHID permissions');
    });

    it('should log random error', async () => {
      const sub = new BehaviorSubject([mockDevice1]);
      jabraService.jabraSdk = await initializeSdk(sub as any) as any;

      const requestSpy = jabraService.requestWebHidPermissions = jest.fn();

      const devicePromise = jabraService.getDeviceFromWebhid(mockDevice2.name);

      await flushPromises();
      expect(requestSpy).toHaveBeenCalled();
      
      sub.error(new Error('random error'));

      await expect(devicePromise).rejects.toThrow('random error');
    });
  });

  describe('deviceHasPermissions', () => {
    Object.defineProperty(window.navigator, 'hid', {
      get: () => ({
        getDevices: () => { return [{ productName: 'test-device' } as any]; }
      }),
      configurable: true
    });
    it('should return true if passed in label exists in getDevices', async () => {
      const deviceHasPermissions = await jabraService.deviceHasPermissions('test-device');
      await flushPromises();

      expect(deviceHasPermissions).toBe(true);
    });
  });

  describe('getPreviouslyConnectedDevice', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('should return matching value from deviceList', async () => {
      const sub = new BehaviorSubject([]);
      jabraService.jabraSdk = await initializeSdk(sub as any) as any;

      const completionSpy = jest.fn();
      const devicePromise = jabraService.getPreviouslyConnectedDevice(mockDevice2.name)
        .then((device) => {
          completionSpy();
          return device;
        });

      await flushPromises();
      expect(completionSpy).not.toBeCalled();

      sub.next([mockDevice1, mockDevice2]);

      const device = await devicePromise;
      expect(device).toBe(mockDevice2);
    });

    it('should return null', async () => {
      const sub = new BehaviorSubject([mockDevice1]);
      jabraService.jabraSdk = await initializeSdk(sub as any) as any;

      const completionSpy = jest.fn();
      const devicePromise = jabraService.getPreviouslyConnectedDevice(mockDevice2.name)
        .then((device) => {
          completionSpy();
          return device;
        });

      await flushPromises();
      expect(completionSpy).not.toBeCalled();

      sub.next([mockDevice1, mockDevice2]);

      const device = await devicePromise;
      expect(device).toBeNull();
    });

    it('should log random error', async () => {
      const sub = new BehaviorSubject([]);
      jabraService.jabraSdk = await initializeSdk(sub as any) as any;

      const devicePromise = jabraService.getPreviouslyConnectedDevice(mockDevice2.name);

      await flushPromises();
      
      sub.error(new Error('random error'));

      await expect(devicePromise).rejects.toThrow('random error');
    });
  });
});
