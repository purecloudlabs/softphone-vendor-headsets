# Anker PowerConf S330

The Anker adapter currently enables only the USB PowerConf S330, vendor ID `0x291a`, product ID
`0x3308`. The audio label must contain `PowerConf S330`. Other Anker devices need their own
descriptor review and hardware testing before being added to the filter or label matcher.

## Connection

Use a browser with `navigator.hid` in a secure context. No vendor desktop software is required.
Previously authorized devices are discovered with `getDevices()`. For first use, the consuming
application must handle `webHidPermissionRequested` and invoke its callback from a user gesture.
The chooser is restricted to the S330's exact USB identifiers.

Hosted desktop applications follow the existing WebHID feature-toggle convention through
`useWebHidOnDesktopAnker` and `hostedContext.supportsWebHid()`. This environment has not been
hardware-validated. An Edge-installed web app uses the normal browser path.

## HID reports

The telephony collection uses usage page `0x0b`, usage `0x01`.

| Direction | Report ID | First byte | Meaning |
| --- | --- | --- | --- |
| Input | 2 | `0x01` | Unmuted state |
| Input | 2 | `0x09` | Muted state |
| Input | 2 | Bit `0x02` set | Call button |
| Output | 3 | `0` / `1` | Ring off / on |
| Output | 4 | `0` / `1` | Mute indicator off / on |
| Output | 5 | Not sent | Advertised hold report; writes rejected by tested hardware |
| Output | 6 | `0` / `2` | Idle / off-hook |

Each output payload is 12 bytes, with the remaining bytes zero. The input mute bit is an absolute
state, not a button edge. Report 6 enables call-time input and resets other indicators, so a full
state update sends off-hook first and then restores ring and mute. The adapter serializes
these updates and ignores transient input while restoring hardware state.

Report 5 returns `NotAllowedError: Failed to write the report.` on the tested S330 even though it
appears in the descriptor. It must not be sent during initialization, call updates or cleanup.
`setHold` records the application's state without writing to the device; hardware hold signaling
is unsupported.

Hardware answer must finish initialization before emitting `deviceAnsweredCall`. The headset
service treats that event as confirmation and can skip a subsequent `answerCall` command.

## Validation

The original extension adapter was exercised with an S330 on Windows in Microsoft Edge and Teams
Web, including an Edge-installed Teams app. The library port was then tested with the same S330
through the Teams extension in Edge. Connection, two-way mute, mute indicator synchronization,
incoming-call answer and hangup were confirmed on the physical device. Ring report writes
are accepted, but audible ring behavior has not been independently confirmed. Hold report writes
were tested and rejected by the device.
Multi-call and cancellation behavior is covered by automated tests and needs additional hardware
testing where the consuming application supports those scenarios.

For a physical regression check:

1. Select the S330 microphone, grant HID permission, and confirm the adapter connects.
2. Join an outgoing call. Mute/unmute in the application and confirm the S330 indicator follows.
3. Mute/unmute with the S330 button and confirm the application follows each state once.
4. End the call with the call button and confirm the application ends the correct conversation.
5. Receive a call, answer with the call button, then repeat mute/unmute and hangup.
6. During an active muted call, reject a second incoming call. Confirm the first remains active
   and muted. End one of multiple active calls and confirm the remaining call stays off-hook.
7. Unplug/replug the device during a call and confirm permission is reused and indicators restore.
8. Switch to another microphone, then press the S330 buttons. Confirm they no longer affect calls.
