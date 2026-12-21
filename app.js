(() => {
  const $ = (id) => document.getElementById(id);
  const transcript = $('transcript');
  const recordBtn = $('recordBtn');
  const recordBtnText = $('recordBtnText');
  const statePill = $('statePill');
  const stateText = $('stateText');
  const timerEl = $('timer');
  const languageSelect = $('languageSelect');
  const statusMessage = $('statusMessage');
  const supportNotice = $('supportNotice');
  const installModelBtn = $('installModelBtn');
  const allowOnline = $('allowOnlineTranscription');
  const audioPanel = $('audioPanel');
  const audioPlayer = $('audioPlayer');
  const copyBtn = $('copyBtn');
  const downloadTextBtn = $('downloadTextBtn');
  const clearBtn = $('clearBtn');
  const downloadAudioBtn = $('downloadAudioBtn');
  const wordCountEl = $('wordCount');
  const charCountEl = $('charCount');
  const saveStatus = $('saveStatus');
  const toastEl = $('toast');
  const installBtn = $('installBtn');

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const LocalSpeechRecognition = window.SpeechRecognition;
  const hasLocalSpeechAPI = Boolean(
    LocalSpeechRecognition &&
    typeof LocalSpeechRecognition.available === 'function' &&
    typeof LocalSpeechRecognition.install === 'function'
  );
  const STORAGE_TEXT = 'voice-notes.transcript.v1';
  const STORAGE_LANG = 'voice-notes.language.v1';
  const ua = navigator.userAgent || '';
  const isFirefox = /Firefox\//i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isFirefoxAndroid = isFirefox && isAndroid;

  let recognition = null;
  let recognitionMode = '';
  let mediaRecorder = null;
  let mediaStream = null;
  let audioChunks = [];
  let audioBlob = null;
  let audioUrl = null;
  let isRecording = false;
  let isStarting = false;
  let shouldRestartRecognition = false;
  let recognitionActive = false;
  let startedAt = 0;
  let timerHandle = null;
  let restartHandle = null;
  let toastHandle = null;
  let saveHandle = null;
  let finalSegment = '';
  let interimSegment = '';
  let sessionPrefix = '';
  let deferredInstallPrompt = null;
  let speechError = '';
  let localModelDownloadInProgress = false;

  try {
    const loadedText = localStorage.getItem(STORAGE_TEXT);
    if (loadedText) transcript.value = loadedText;
    const savedLanguage = localStorage.getItem(STORAGE_LANG);
    if (savedLanguage && [...languageSelect.options].some((o) => o.value === savedLanguage)) {
      languageSelect.value = savedLanguage;
    }
  } catch (_) {
    // Private browsing may restrict local storage; recording and copying still work.
  }

  function setStatus(message, type = '') {
    statusMessage.textContent = message;
    statusMessage.className = 'status-message' + (type ? ` ${type}` : '');
  }

  function setPill(mode, label) {
    statePill.className = 'state-pill' + (mode ? ` ${mode}` : '');
    stateText.textContent = label;
  }

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    window.clearTimeout(toastHandle);
    toastHandle = window.setTimeout(() => toastEl.classList.remove('show'), 2700);
  }

  function wordCount(value) {
    const cleaned = value.trim();
    return cleaned ? cleaned.split(/\s+/u).length : 0;
  }

  function updateTranscriptUI(save = true) {
    const value = transcript.value;
    wordCountEl.textContent = String(wordCount(value));
    charCountEl.textContent = `${value.length.toLocaleString()} character${value.length === 1 ? '' : 's'}`;
    const hasText = value.trim().length > 0;
    copyBtn.disabled = !hasText;
    downloadTextBtn.disabled = !hasText;
    clearBtn.disabled = !hasText && !audioBlob;
    if (save) {
      saveStatus.innerHTML = '<span class="saved-check">✓</span> Saving…';
      window.clearTimeout(saveHandle);
      saveHandle = window.setTimeout(() => {
        try {
          localStorage.setItem(STORAGE_TEXT, value);
          saveStatus.innerHTML = '<span class="saved-check">✓</span> Saved on this device';
        } catch (_) {
          saveStatus.textContent = 'Local saving unavailable in this browser';
        }
      }, 180);
    }
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function startTimer() {
    startedAt = Date.now();
    timerEl.textContent = '00:00';
    window.clearInterval(timerHandle);
    timerHandle = window.setInterval(() => {
      timerEl.textContent = formatTime((Date.now() - startedAt) / 1000);
    }, 300);
  }

  function stopTimer() {
    window.clearInterval(timerHandle);
    timerHandle = null;
    if (startedAt) timerEl.textContent = formatTime((Date.now() - startedAt) / 1000);
  }

  function setTranscriptFromSession() {
    const speech = `${finalSegment}${interimSegment}`.trim();
    const divider = sessionPrefix && speech ? '\n\n' : '';
    transcript.value = `${sessionPrefix}${divider}${speech}`;
    updateTranscriptUI(true);
  }

  function humanError(error) {
    const messages = {
      'not-allowed': 'Speech recognition permission was blocked. Check this site’s microphone permission.',
      'service-not-allowed': 'The requested speech service is unavailable. Your audio recording can still be downloaded.',
      'audio-capture': 'No microphone was found. Check your device microphone and try again.',
      'network': 'The browser speech service could not connect. Your audio remains in this browser; check the online-recognition setting.',
      'language-not-supported': 'This browser does not have a speech model for that language. Try a different language or use keyboard dictation.',
      'no-speech': 'No speech was detected yet. Speak clearly near the microphone.',
      'aborted': 'Transcription was stopped.',
      'bad-grammar': 'The browser could not process the speech. Try again in a quieter place.'
    };
    return messages[error] || `Speech recognition stopped (${error}). Your audio recording is not affected.`;
  }

  function showSupportNotice(message) {
    supportNotice.textContent = message;
    supportNotice.hidden = false;
  }

  function hideSupportNotice() {
    supportNotice.textContent = '';
    supportNotice.hidden = true;
  }

  function updateInstallButton() {
    if (isFirefoxAndroid) {
      installBtn.textContent = 'Install on tablet';
      installBtn.hidden = false;
    }
  }

  if (isFirefoxAndroid) {
    showSupportNotice('Firefox for Android can record and install this app, but it does not currently provide website speech recognition. Recording stays here; for text, stop and dictate again into the text box with your Android keyboard microphone. Keyboard privacy depends on its provider/settings.');
  } else if (!SpeechRecognition) {
    showSupportNotice('This browser does not expose speech recognition to websites. Audio recording still works; after stopping, tap the transcript box and use your device keyboard microphone to dictate.');
  } else if (!window.isSecureContext) {
    showSupportNotice('Microphone access needs a secure page (HTTPS). Open this app from its HTTPS address, then allow microphone access.');
  }
  updateInstallButton();

  function makeRecognition(localOnly) {
    if (!SpeechRecognition) return null;
    const rec = new SpeechRecognition();
    rec.lang = languageSelect.value;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    if ('processLocally' in rec) rec.processLocally = Boolean(localOnly);
    recognitionMode = localOnly ? 'on-device' : 'browser service';

    rec.onstart = () => {
      recognitionActive = true;
      if (isRecording) {
        setPill('recording', 'Recording');
        if (!speechError) {
          const modeText = localOnly
            ? 'On-device transcription is active; your speech stays on this device.'
            : 'Online recognition is active; your browser’s speech provider may process the audio.';
          setStatus(modeText, 'success');
        }
      }
    };

    rec.onresult = (event) => {
      interimSegment = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const spoken = result[0] && result[0].transcript ? result[0].transcript.trim() : '';
        if (!spoken) continue;
        if (result.isFinal) finalSegment += `${spoken} `;
        else interimSegment += `${spoken} `;
      }
      setTranscriptFromSession();
    };

    rec.onerror = (event) => {
      speechError = event.error || 'unknown';
      const fatal = ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network'];
      if (fatal.includes(event.error)) shouldRestartRecognition = false;
      setStatus(humanError(event.error), 'error');
      if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(event.error)) {
        setPill(isRecording ? 'recording' : '', isRecording ? 'Recording audio only' : 'Ready');
      }
    };

    rec.onend = () => {
      recognitionActive = false;
      if (isRecording && shouldRestartRecognition && !recognitionActive) {
        window.clearTimeout(restartHandle);
        restartHandle = window.setTimeout(() => {
          if (!isRecording || !shouldRestartRecognition || recognitionActive) return;
          try { rec.start(); } catch (_) { /* onend can race with an in-flight start */ }
        }, 350);
      }
    };
    return rec;
  }

  function beginRecognition(localOnly) {
    if (!isRecording || !SpeechRecognition) return;
    recognition = makeRecognition(localOnly);
    try {
      recognition.start();
    } catch (_) {
      shouldRestartRecognition = false;
      setPill('recording', 'Recording audio only');
      setStatus('The browser could not start speech recognition. Your audio remains local; check microphone permission or use keyboard dictation.', 'error');
    }
  }

  async function prepareRecognition() {
    if (!SpeechRecognition) {
      shouldRestartRecognition = false;
      setPill('recording', 'Recording audio only');
      setStatus('Automatic transcription is unavailable in this browser. Your audio is being recorded locally; keyboard dictation is a separate fallback.', 'error');
      return;
    }

    const lang = languageSelect.value;
    let localStatus = 'unavailable';
    if (hasLocalSpeechAPI) {
      try {
        setStatus('Checking for an on-device language model…');
        localStatus = await LocalSpeechRecognition.available({ langs: [lang], processLocally: true });
      } catch (_) {
        localStatus = 'unavailable';
      }
      if (!isRecording) return;

      if (localStatus === 'available') {
        beginRecognition(true);
        return;
      }
      if (['downloadable', 'downloading'].includes(localStatus) && !allowOnline.checked) {
        shouldRestartRecognition = false;
        installModelBtn.hidden = false;
        installModelBtn.disabled = false;
        installModelBtn.textContent = `Download on-device ${languageSelect.options[languageSelect.selectedIndex].text} model`;
        setPill('recording', 'Recording audio only');
        setStatus('An on-device language pack is needed. Download it to transcribe privately; your recording continues on this device.');
        showSupportNotice('The language pack is provided by your browser and is downloaded to your device. It is not a transcript or a recording upload.');
        return;
      }
    }

    if (allowOnline.checked) {
      beginRecognition(false);
      if (localStatus !== 'available') {
        setStatus('Using the browser’s speech service. Depending on the browser/provider, audio may be sent off this device for recognition.', '');
      }
      return;
    }

    shouldRestartRecognition = false;
    setPill('recording', 'Recording audio only');
    if (hasLocalSpeechAPI && localStatus === 'unavailable') {
      setStatus('No on-device model is available for this language. Recording remains local; select another language or explicitly allow online recognition.', 'error');
    } else {
      setStatus('This browser has no on-device speech mode. Recording remains local. To transcribe, explicitly allow online recognition or use keyboard dictation.', 'error');
    }
  }

  installModelBtn.addEventListener('click', async () => {
    if (!hasLocalSpeechAPI || localModelDownloadInProgress) return;
    localModelDownloadInProgress = true;
    installModelBtn.disabled = true;
    installModelBtn.textContent = 'Downloading language pack…';
    setStatus('Downloading the browser’s on-device language pack. Your audio is not uploaded by this app.');
    try {
      const ok = await LocalSpeechRecognition.install({ langs: [languageSelect.value], processLocally: true });
      if (ok) {
        installModelBtn.hidden = true;
        showSupportNotice('On-device language pack is ready. Recognition can run locally on supported browsers.');
        if (isRecording) {
          shouldRestartRecognition = true;
          beginRecognition(true);
        } else {
          setStatus('On-device language pack installed. Start recording to transcribe locally.', 'success');
        }
      } else {
        setStatus('The browser could not install this language pack. Try another language or explicitly allow online recognition.', 'error');
      }
    } catch (_) {
      setStatus('The browser could not install this language pack. Your audio recording remains local.', 'error');
    } finally {
      localModelDownloadInProgress = false;
      installModelBtn.disabled = false;
      if (!installModelBtn.hidden) installModelBtn.textContent = `Download on-device ${languageSelect.options[languageSelect.selectedIndex].text} model`;
    }
  });

  function stopStream() {
    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      mediaStream = null;
    }
  }

  function audioExtension(type = '') {
    if (type.includes('mp4')) return 'm4a';
    if (type.includes('ogg')) return 'ogg';
    return 'webm';
  }

  function createDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function clearOldAudio() {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = null;
    audioBlob = null;
    audioPlayer.pause();
    audioPlayer.removeAttribute('src');
    audioPlayer.load();
    audioPanel.hidden = true;
  }

  async function startRecording() {
    if (isRecording || isStarting) return;
    isStarting = true;
    recordBtn.disabled = true;
    speechError = '';
    finalSegment = '';
    interimSegment = '';
    sessionPrefix = transcript.value.trim();
    clearOldAudio();
    audioChunks = [];
    mediaRecorder = null;
    recognition = null;
    recognitionMode = '';
    shouldRestartRecognition = Boolean(SpeechRecognition);
    installModelBtn.hidden = true;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('secure-context');
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (error) {
      const message = error && error.message === 'secure-context'
        ? 'Microphone access requires HTTPS. Open this app from its secure address.'
        : (error && error.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow it for this site in Firefox/Android settings, then try again.'
          : 'Could not open the microphone. Check permission and make sure no other app is using it.');
      setStatus(message, 'error');
      setPill('', 'Ready');
      stopStream();
      isStarting = false;
      recordBtn.disabled = false;
      return;
    }

    if (window.MediaRecorder) {
      try {
        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
        const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type));
        mediaRecorder = mimeType ? new MediaRecorder(mediaStream, { mimeType }) : new MediaRecorder(mediaStream);
        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size) audioChunks.push(event.data);
        };
        mediaRecorder.onerror = () => setStatus('Audio recording had an error. Transcription may still be available.', 'error');
        mediaRecorder.onstop = () => {
          const type = mediaRecorder && mediaRecorder.mimeType ? mediaRecorder.mimeType : (audioChunks[0]?.type || 'audio/webm');
          audioBlob = new Blob(audioChunks, { type });
          if (audioBlob.size > 0) {
            audioUrl = URL.createObjectURL(audioBlob);
            audioPlayer.src = audioUrl;
            audioPanel.hidden = false;
            setStatus('Recording finished. Play it back or download it if you want to keep the audio.', 'success');
          }
          stopStream();
          updateTranscriptUI(false);
          setPill('', 'Ready');
        };
        mediaRecorder.start(1000);
      } catch (_) {
        mediaRecorder = null;
        setStatus('Audio file recording is not supported here. Live transcription may still be available.', 'error');
      }
    }

    isRecording = true;
    isStarting = false;
    recordBtn.disabled = false;
    recordBtn.classList.add('is-recording');
    recordBtn.setAttribute('aria-label', 'Stop recording');
    recordBtnText.textContent = 'Stop recording';
    languageSelect.disabled = true;
    allowOnline.disabled = true;
    setPill('recording', 'Recording');
    startTimer();

    if (!mediaRecorder) {
      showSupportNotice('The browser could not save an audio file in this session. You may still get live transcription if speech recognition is supported.');
    }
    await prepareRecognition();
  }

  function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    shouldRestartRecognition = false;
    window.clearTimeout(restartHandle);
    stopTimer();
    recordBtn.classList.remove('is-recording');
    recordBtn.setAttribute('aria-label', 'Start recording');
    recordBtnText.textContent = 'Start recording';
    languageSelect.disabled = false;
    allowOnline.disabled = false;
    installModelBtn.hidden = true;

    if (recognition) {
      try { recognition.stop(); } catch (_) { /* already stopped */ }
    }
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch (_) { stopStream(); }
      setPill('processing', 'Finishing');
      if (!speechError) setStatus('Finishing your recording…');
    } else {
      stopStream();
      setPill('', 'Ready');
      if (!speechError) setStatus('Recording stopped. Review and edit your transcript below.', 'success');
    }
    interimSegment = '';
    setTranscriptFromSession();
  }

  recordBtn.addEventListener('click', () => {
    if (isRecording) stopRecording();
    else startRecording();
  });

  transcript.addEventListener('input', () => updateTranscriptUI(true));
  languageSelect.addEventListener('change', () => {
    try { localStorage.setItem(STORAGE_LANG, languageSelect.value); } catch (_) { /* private mode */ }
  });
  allowOnline.addEventListener('change', () => {
    if (allowOnline.checked) {
      setStatus('Online recognition is allowed by you. When used, your browser’s speech provider may process the audio.');
    } else {
      setStatus('Online recognition is off. The app will use on-device recognition only when available.');
    }
  });

  copyBtn.addEventListener('click', async () => {
    const text = transcript.value.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Transcript copied');
    } catch (_) {
      transcript.focus();
      transcript.select();
      const ok = document.execCommand('copy');
      window.getSelection()?.removeAllRanges();
      toast(ok ? 'Transcript copied' : 'Select and copy the text manually');
    }
  });

  downloadTextBtn.addEventListener('click', () => {
    const text = transcript.value.trim();
    if (!text) return;
    const blob = new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' });
    const date = new Date().toISOString().slice(0, 10);
    createDownload(blob, `voice-notes-${date}.txt`);
    toast('Text file saved');
  });

  downloadAudioBtn.addEventListener('click', () => {
    if (!audioBlob) return;
    const date = new Date().toISOString().slice(0, 10);
    createDownload(audioBlob, `voice-recording-${date}.${audioExtension(audioBlob.type)}`);
    toast('Audio download started');
  });

  clearBtn.addEventListener('click', () => {
    if (isRecording) stopRecording();
    transcript.value = '';
    finalSegment = '';
    interimSegment = '';
    sessionPrefix = '';
    try { localStorage.removeItem(STORAGE_TEXT); } catch (_) { /* private mode */ }
    clearOldAudio();
    updateTranscriptUI(false);
    saveStatus.innerHTML = '<span class="saved-check">✓</span> Cleared from this device';
    timerEl.textContent = '00:00';
    setPill('', 'Ready');
    setStatus('Transcript and in-page audio were cleared. Downloaded files are not affected.');
    toast('Cleared');
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) {
      if (isFirefoxAndroid) {
        toast('In Firefox, open the ⋮ menu and tap Install (or Add to Home screen).');
      } else {
        toast('Open your browser menu and choose Install app or Add to Home screen.');
      }
      return;
    }
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    toast('Voice Notes installed');
  });

  window.addEventListener('pagehide', () => {
    if (isRecording) stopRecording();
    stopStream();
  });

  updateTranscriptUI(false);

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {
        // App remains usable online if service-worker installation is unavailable.
      });
    });
  }
})();
