# Voice Notes — Firefox-friendly Android voice notes PWA

A Progressive Web App designed to install from Firefox for Android or Chrome on an Android phone/tablet. It records audio in the browser, provides copyable/editable text, and supports live speech recognition where the browser exposes it. The default is **on-device recognition only**; online recognition is a separate, unchecked opt-in.

## Install on an Android tablet in Firefox

1. Open the app's secure **HTTPS** address in Firefox for Android.
2. Tap the **⋮** menu and choose **Install** (or **Add to Home screen**, depending on Firefox version).
3. Allow microphone access when prompted. Pick the spoken language before recording.
4. Launch Voice Notes from the tablet's home screen.

The included manifest and 192/512 px icons are set up for installation. The app must be served from HTTPS (or localhost for development). This is an installed web app/home-screen app, **not a Play Store APK**.

## Speech recognition compatibility

- **Firefox for Android:** audio recording works, but Firefox Android does not currently expose the Web Speech `SpeechRecognition` API to websites. The app explains this and offers a manual fallback: stop recording, tap the text field, then use the Android keyboard's microphone to dictate the text again. This fallback does not automatically transcribe the saved audio file; keyboard-provider privacy settings apply.
- **Firefox desktop 160+:** on-device speech recognition is available for supported languages. The app checks for an on-device language pack and offers to install it in the browser. The browser supplies the model.
- **Chrome/other browsers:** automatic recognition depends on each browser's support. On-device recognition is preferred only if the browser exposes the local API and has a language model. Otherwise, the app keeps online recognition off unless the user explicitly enables **Allow online speech recognition**.

Some browsers/devices may limit simultaneous audio recording and speech recognition. The audio recording can still be downloaded if transcription is unavailable.

## Where the voice and text are stored

- **App code:** does not upload audio or transcript to a Voice Notes server. Audio is held as a temporary in-memory recording in the page; download it to keep a file. Closing the page clears the in-page recording.
- **Transcript:** saved in this browser's local storage until the user clears it or clears browser data. The Clear button removes the app's stored transcript and in-page recording; downloaded files are unaffected.
- **On-device speech mode:** recognition is performed by the browser on the device after its language pack is available.
- **Online mode:** unchecked by default. If enabled, the browser's speech provider may receive/process microphone audio. Provider-specific handling and retention are outside the app's control.
- **Android keyboard dictation:** processed according to the keyboard/Android speech-provider settings, not by this app.

The service worker caches only the app shell (HTML/CSS/JS, manifest, and icons), not microphone audio or transcript.

## Features

- Start/stop audio recording with timer, playback, and audio download.
- Live transcript when supported and permitted by the chosen privacy mode.
- Language choices including English (India), Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Punjabi, Tamil, Telugu, and Urdu.
- Editable text, word and character counts, one-tap copy, and `.txt` download.
- Transcript and language preference saved in browser local storage.
- Responsive tablet/phone layout, install manifest, and offline app-shell cache.

## Local preview / hosting

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

Use HTTPS for microphone access and home-screen installation outside localhost. Deploy this folder to any static HTTPS host to install it on a tablet.
