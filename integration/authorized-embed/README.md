# HelloView 4.2 — authorized embedded-player synchronization foundation

Status: **isolated unit-tested foundation, not a released player or account sync.**
The working 4.1.1 Windows adapter, addon, and Render deployment remain unchanged.
This module is provider-independent and contains no live playback URL, network
access, account token, cookie, scraping, stream extraction or protection bypass.
Use only owned or licensed content that the provider authorizes for embedding,
including any soundtracks and other rights. The synthetic events in the tests
are invented, not recordings or captures from a third-party player.

## Integrating into a supported player host

The official Stremio Web frontend exposes the callbacks `timeChanged`,
`seek`, `pausedChanged` and `ended` through its `usePlayer` hook. Its
player model sends these (in milliseconds) through its own Core transport:
https://github.com/Stremio/stremio-web/blob/development/src/routes/Player/usePlayer.js#L111-L160
The corresponding actions are declared in Core:
https://github.com/Stremio/stremio-core/blob/development/src/runtime/msg/action.rs

This library is designed to be bound inside that active player lifecycle, not
to an account endpoint. It intentionally never discovers or accesses any
tokens or internal profile state. A WebView2 window by itself does not have
this host context. The selected movie/episode model must already be loaded,
and the parent must bind a new bridge to the explicitly authorized iframe's
origin, real WindowProxy, video identity, and current session. No arbitrary
provider configuration or direct cloud API is supplied.

The host passes the four callbacks from the active player's existing hook.
It must check the active selection (catalog item AND video/episode) before
each event and dispose of the bridge and frame on change or close. It must
not dispatch outside the current player lifecycle. On an acknowledged
seek, dispatch Seek rather than a decreasing TimeChanged. For completion,
accept only a real event near the reported end. Source numbers are seconds;
the module validates and converts them to integer milliseconds.
Finite VOD durations are limited to 48 hours; live content is not supported.

## Controls

A host can pass a trusted `seekToSeconds` or `seekBySeconds` callback (not both) ONLY where the licensed
player explicitly provides and authorizes a real-time seek command. It accepts
or refuses synchronously; the new progress comes only from the actual
`seeked` message. When no such callback is available, all four +-10/30s
commands are unavailable (no reload, guessed commands, DOM manipulation or
stream access). The host is responsible for a visible timeout/failure and
can release a pending seek using `cancelPendingSeek` without fabricating
progress. Keyboard shortcuts and buttons are not wired into the live UI.

`host-session.mjs` now binds the message listener, the selected catalog/video
session guard, a relative or absolute seek capability, real seek acknowledgement,
a visible timeout notification callback, and cleanup when the selection changes.
It does not create, discover, or navigate to playback URLs. The UI host must
pass a unique selection key for each active player/session and dispose when
the active route changes. Without a trusted callback the four jumps remain
disabled, not simulated.

## Remaining integration gates

1. Obtain an authorized embed fixture and its documented seek contract.
2. Implement the authorized-player route in a Stremio Web/Core-integrated
   client, with its normal active selection and login flow. Pass the existing
   active player callbacks; use a new frame per content selection.
3. Exercise actual licensed playback and four seek jumps, and check events
   against observed progress. Test fullscreen, video switch and reconnect.
4. Sign in normally with the user's account in the chosen client; verify
   movie and episode resume in Continue Watching after reopening and on an
   independently signed-in device. No account sync has been attempted in the
   tests below.

```sh
node --test integration/authorized-embed/*.test.mjs
```

Sixteen tests cover source/frame/session isolation, field validation, millisecond
conversion, seek ordering, all four commands, timeout/failure, episode
isolation and completion, plus listener lifecycle, relative command acknowledgement,
invalid configuration and timeout cleanup. They use mocked callbacks, not a running Core or
actual account. No changes to the stable 4.1.1 branch or Render are required.

## Independent account-sync acceptance test (existing authorized native demo)

The existing original silent synthetic content is hosted by the user's addon,
not a third-party player. Use the actual Stremio client with its ordinary
sign-in, the existing `HelloView Native Demo` addon, and its two catalog entries.
For a cross-device test, on device A play the 75-second movie and stop at
approximately 35 s; on device B, signed into the same account, open the test
movie from Continue Watching and verify the resume position (allow a few
seconds of checkpoint delay). Repeat for episode 1 stopping at approximately
20 s and episode 2 at approximately 45 s; keep the two episode IDs distinct.
Confirm that progress has not marked the title finished, and note the stream
transport chosen. MP4 and HLS are separate existing sources.
This checks native Stremio account progress independently of the embedded
adapter. It does NOT prove that an external WebView2 iframe syncs to Core.
Do not use a third-party catalog or any real film for this test.

## 4.2 read-only direction (source overlay)

See [the Stremio Web read-only overlay](../stremio-web-readonly/README.md).
The original player owns the controls; its validated telemetry is connected
to the existing upstream Player hook in the source overlay for the three
original silent demo assets only. An external seek API is no longer a
prerequisite for using the player's own controls. Account and Windows
runtime verification remain pending. The optional command API in this module
is retained for regression compatibility but is not supplied by that overlay.
