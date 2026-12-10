# Changelog
All notable changes to this project will be documented in this file.
The format is based on [Keepa Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

# [Unreleased](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v4.2.0...HEAD)
## Added
* [STREAM-3137](https://inindca.atlassian.net/browse/STREAM-3137) - Added the optional `allowWebHid` config. When `false`, no vendor uses WebHID: Poly uses Poly Hub, Jabra on desktop uses its native integration, and `webHidPermissionRequested` is not emitted. Unset or `true` keeps the current behaviour.
## Changed
* [STREAM-2690](https://inindca.atlassian.net/browse/STREAM-2690) - Update CODEOWNERS to reflect the current team.
## Fixed
* [STREAM-3019](https://inindca.atlassian.net/browse/STREAM-3019) - Fixed Jabra WebHID call controls staying "Not Running" after load. A reconnect while the first jabra-js init was still pending created a second jabra-js instance that never saw the device. The library now creates one instance and ignores a connect that was superseded by a disconnect.
* [STREAM-1871](https://inindca.atlassian.net/browse/STREAM-1871) - Fixed issue where using the hold gesture on an EPOS/Sennheiser headset during an outgoing call would end the call. Outgoing calls are now marked as active on the headset so hold works the same as on incoming calls. Also reset the demo app's hold and mute state when a call ends.

# [v4.2.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v4.1.0...v4.2.0)
## Changed
* [STREAM-2419](https://inindca.atlassian.net/browse/STREAM-2419) - Vendor the `@hp/call-control-sdk` files instead of resolving them from a git repository. The git specifier made it an exotic subdependency, which blocked installs for downstream consumers under stricter package manager rules such as pnpm's `blockExoticSubdeps`.

# [v4.1.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v4.0.0...v4.1.0)
## Added
* [no-jira] - Functionality for VBeT to hold and unhold calls
## Fixed
* [STREAM-2242](https://inindca.atlassian.net/browse/STREAM-2242) - Fixing issues that were found during Bughunt.  One was a regression for the Jabra implementations so they can be used on desktop apps, the other was an issue around trying to use Poly WebHID on a Mac desktop app that does not support WebHID, now we fall back to legacy Plantronics
* [STREAM-2285](https://inindca.atlassian.net/browse/STREAM-2242) - Fixed issue around rejecting a second incoming call would put the initial active call on hold

# [v4.0.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v3.0.3...v4.0.0)
## Added
* [STREAM-1048](https://inindca.atlassian.net/browse/STREAM-1688) - Added additional logging to help with debugging in the future
* [STREAM-1795](https://inindca.atlassian.net/browse/STREAM-1795) - Added in new implementation for Poly HP devices that use WebHID as opposed to secondary application

# [v3.0.3](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v3.0.2...v3.0.3)
## Fixed
* [STREAM-1688](https://inindca.atlassian.net/browse/STREAM-1688) - Reset mute and hold on the Plantronics/Poly device before terminating a call, and emit a hold status change event so the consuming app stays in sync. Prevents a stale mute/hold state from carrying over to the next call.
* [STREAM-1867](https://inindca.atlassian.net/browse/STREAM-1867) - Added optional chaining to help with an issue around media helper in the desktop app.  Now if `hostedContext` is undefined, there will be no more issues


# [v3.0.2](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v3.0.1...v3.0.2)
## Fixed
* [STREAM-1800](https://inindca.atlassian.net/browse/STREAM-1800) - Fixed Yealink WebHID report ID resolution for devices (like the UH38) that nest telephony input reports in a child HID collection.

## Added
* [STREAM-1707](https://inindca.atlassian.net/browse/STREAM-1707) - Added UI integration tests for the react app.

# [v3.0.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v3.0.0...v3.0.1)
## Fixed
* [STREAM-456](https://inindca.atlassian.net/browse/STREAM-456) - Fixed issue with Jabra Native implementation when Jabra WebHID feature toggle is disabled

# [v3.0.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.7...v3.0.0)
## Breaking Changes
* [STREAM-1642](https://inindca.atlassian.net/browse/STREAM-1642) - Replace `uuid` with native `globalThis.crypto.randomUUID()`. `randomUUID()` has been widely available in browsers since 2022, so this should only affect you if you use vendor-headsets in an older browser.
* [no-jira] - Minimum Node.js version bumped to v24.
## Changed
* [STREAM-456](https://inindca.atlassian.net/browse/STREAM-456) - Removed internal, antiquated value in favor of a more proper approach involving a passed in value from the consuming app. Bump TypeScript from v4 to v5.
## Added
* [STREAM-881](https://inindca.atlassian.net/browse/STREAM-881) - Generate a test report in JUnit.xml format. Added jest-junit v16.
* [STREAM-456](https://inindca.atlassian.net/browse/STREAM-456) - Added capabilities to use WebHID on the desktop app
## Fixed
* [STREAM-1586](https://inindca.atlassian.net/browse/STREAM-1586) - Fix test failures due to missing value from imported dependency

# [v2.5.7](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.6...v2.5.7)
## Changed
* [STREAM-619](https://inindca.atlassian.net/browse/STREAM-619) - Removed pipeline infrastructure from open-source.

# [v2.5.6](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.5...v2.5.6)
## Changed
* [STREAM-484](https://inindca.atlassian.net/browse/STREAM-484) - Migrated to Jenkins webappPipelineV2.

# [v2.5.5](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.4...v2.5.5)
## Fixed
* [STREAM-331](https://inindca.atlassian.net/browse/STREAM-331) - Plantronics devices weren't resetting their state upon disconnect
* [no-jira] - Yealink provided fix that helped with conflict while sharing with Teams

# [v2.5.4](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.3...v2.5.4)
## Fixed
* [STREAM-259](https://inindca.atlassian.net/browse/STREAM-259) - added in guard for EPOS reject call to only bubble up events in the case of a "Notification" type message to avoid issues with "Acknowledgements"

# [v2.5.3](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.2...v2.5.3)
## Added
* [no-jira] Refactored VBeT implementation to better accommodate more devices; moved code out in favor of VBeT SDK

# [v2.5.2](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.1...v2.5.2)
## Fixed
* [STREAM-168](https://inindca.atlassian.net/browse/STREAM-168) - resetHeadsetState should not attempt if headset is not connected

# [v2.5.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.5.0...v2.5.1)
## Fixed
* [STREAM-73](https://inindca.atlassian.net/browse/STREAM-73) - fix for issue where Sennheiser/EPOS devices maintained a mute state when starting a new call
* [STREAM-74](https://inindca.atlassian.net/browse/STREAM-73) - fix for issue where the WebHID permission modal popped up constantly for Jabra

# [v2.5.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.4.5...v2.5.0)
## Added
* [no-jira] Support added for two new vendors VBeT and CyberAcoustics

# [v2.4.5](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.4.4...v2.4.5)
## Fixed
* [no-jira] Fixed issue around Jabra persisting a value between calls causing issues

# [v2.4.4](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.4.3...v2.4.4)
## Fixed
* [no-jira] Fix issue around plantronics unregistering during headset orchestration causing loss of call controls

# [v2.4.3](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.4.1...v2.4.3)
## fixed
* [no-jira] Update uuid to v9.0.1
* [PCM-2224](https://inindca.atlassian.net/browse/PCM-2224) - make jabra multi call slightly better
* [PCM-2224](https://inindca.atlassian.net/browse/PCM-2224) - Allow silent fail of rejectCall with flag; made resetHeadsetStateForCall rejectCall by default since most vendors do that anyway

# [v2.4.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.4.0...v2.4.1)
* [PCM-2224](https://inindca.atlassian.net/browse/PCM-2224) - Allow silent fail of rejectCall with flag

# [v2.4.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.3.3...v2.4.0)
## Fixed
* [PCM-2252](https://inindca.atlassian.net/browse/PCM-2252) - Fix double hangup with jabra native and concurrent calls.

## Added
* [PCM-2227](https://inindca.atlassian.net/browse/PCM-2227) - add deviceIsSupported fn to headset

# [v2.3.3](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.3.2...v2.3.3)
## Fixed
* [PCM-2184](https://inindca.atlassian.net/browse/PCM-2184) - Fix snyk vuln: utils

# [v2.3.2](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.3.1...v2.3.2)
## Fixed
* [PCM-2159](https://inindca.atlassian.net/browse/PCM-2159) - Fixed various issues around state, primarily with plantronics headsets

# [v2.3.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.3.0...v2.3.1)
## Fixed
* [SERVOPS-33064](https://inindca.atlassian.net/browse/SERVOPS-33064) - Fixed issue where Jabra Native overwrites CEF registration, preventing the use of external links to place call

# [v2.3.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.2.1...v2.3.0)
## Added
* Functionality for new Vendor: Yealink

# [v2.2.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.2.0...v2.2.1)
## Fixed
* [PCM-2007](https://inindca.atlassian.net/browse/PCM-2007) - Fixed issue with switching devices during active call
* [PCM-2016](https://inindca.atlassian.net/browse/PCM-2016) - Remove boostrap/jquery dependency

# [v2.2.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.1.0...v2.2.0)
## Fixed
* [PCM-1974](https://inindca.atlassian.net/browse/PCM-1974) - Added in logic to properly handle auto answer scenarios
* [PCM-1975](https://inindca.atlassian.net/browse/PCM-1975) - Added in logic to properly handle auto answer scenarios

# [v2.1.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.0.2...v2.1.0)
## Added
* [PCM-1965](https://inindca.atlassian.net/browse/PCM-1965) - Allow passing in the app name to the headset library for registration purposes

# [v2.0.2](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.0.1...v2.0.2)
## Fixed
* Fixed issue with Jabra conversation IDs

# [v2.0.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v2.0.0...v2.0.1)
## Fixed
* Added line in for Plantronics to ensure a rejected call is terminated on the device as well

# [v2.0.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v1.0.1...v2.0.0)
## Breaking Changes
* The `deviceMuteChanged` event has been removed. Please use the `deviceMuteStatusChanged` event.
## Added
* [PCM-1903](https://inindca.atlassian.net/browse/PCM-1903) - Add headset state management

# [v1.0.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v1.0.0...v1.0.1)
### Fixed
* [no-jira] - Fixed issue if no device label is supplied; Delayed initialization of Jabra SDK

# [v1.0.0](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v0.1.3...v1.0.0)
Major version bump

# [v0.1.3](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v0.1.2...v0.1.3)
### Fixed
* [PCM-1668](https://inindca.atlassian.net/browse/PCM-1668) - Put string related responsibilities in the library rather than consuming app; fixed test app

# [v0.1.2](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v0.1.1...v0.1.2)
### Added
* [PCM-1668](https://inindca.atlassian.net/browse/PCM-1668) - Added logic to better accommodate reject call functionality

### Fixed
* [PCM-1668](https://inindca.atlassian.net/browse/PCM-1668) - Changed how consuming app receives connection status to ensure accuracy

# [v0.1.1](https://github.com/purecloudlabs/softphone-vendor-headsets/compare/v0.1.0...v0.1.1)
### Fixed
* [PCM-1668](https://inindca.atlassian.net/browse/PCM-1668) - Updated function within headset library to help with integration into consuming apps

# [v0.1.0](https://github.com/purecloudlabs/softphone-vendor-headsets/tree/d230063938501788fff660924cb1f530c1685499)
### Added
* [PCM-1684](https://inindca.atlassian.net/browse/PCM-1684) - Added logic to now handle Sennheiser's rebranded devices, EPOS.
* [PCM-1667](https://inindca.atlassian.net/browse/PCM-1667) - Completed the work started on the new headset library. Included logic for three vendors: Jabra, Poly/Plantronics and
    Sennheiser/EPOS. Each headset can now use call controls from the device itself
