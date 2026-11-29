const monthTitle = document.querySelector('#monthTitle');
const paperMonth = document.querySelector('#paperMonth');
const paperYear = document.querySelector('#paperYear');
const calendarGrid = document.querySelector('#calendarGrid');
const calendarPaper = document.querySelector('#calendarPaper');
const upNextList = document.querySelector('#upNextList');
const todayPill = document.querySelector('#todayPill');
const eventDialog = document.querySelector('#eventDialog');
const eventForm = document.querySelector('#eventForm');
const focusOverlay = document.querySelector('#focusOverlay');
const timerDisplay = document.querySelector('#timerDisplay');
const timerProgress = document.querySelector('#timerProgress');
const timerStartButton = document.querySelector('#timerStartButton');
const soundToggle = document.querySelector('#soundToggle');
const authButton = document.querySelector('#authButton');
const googleSyncButton = document.querySelector('#googleSyncButton');

const today = new Date();
today.setHours(0, 0, 0, 0);
let displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let toastTimeout;
let timerInterval = null;
let timerDuration = 25 * 60;
let timerRemaining = timerDuration;
let soundEnabled = false;
let audioContext;
let firebaseAuth = null;
let firebaseDb = null;
let firebaseStorage = null;
let cloudUser = null;
let stopWatchingCloudEvents = null;
let firebaseReady = false;
let firebaseStorageReady = false;
let firebaseStatus = 'unconfigured';
let authGeneration = 0;
const migratedUsers = new Set();

function makeEventId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function isValidEvent(event) {
  return typeof event.title === 'string' &&
    typeof event.date === 'string' &&
    typeof event.time === 'string' &&
    ['green', 'lilac', 'peach'].includes(event.color);
}

function readStoredEvents(storageKey = 'sunday-events') {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(stored)
      ? stored.filter(isValidEvent).map((event) => ({ ...event, id: event.id || makeEventId() }))
      : [];
  } catch (error) {
    console.error('Could not read saved calendar events.', error);
    showToast('Saved events could not be loaded.');
    return [];
  }
}

let guestEvents = readStoredEvents();
let events = guestEvents;

function eventStorageKey(uid) {
  return uid ? `sunday-events:${uid}` : 'sunday-events';
}

function wallpaperStorageKey(uid) {
  return uid ? `sunday-wallpaper:${uid}` : 'sunday-wallpaper';
}

function saveEventsLocally(nextEvents, uid = cloudUser?.uid) {
  try {
    localStorage.setItem(eventStorageKey(uid), JSON.stringify(nextEvents));
    if (!uid) guestEvents = nextEvents;
    return true;
  } catch (error) {
    console.error('Could not save calendar events locally.', error);
    showToast('Events could not be saved in this browser.');
    return false;
  }
}

function setAuthUi(user) {
  const signedIn = Boolean(user);
  const name = user?.displayName || user?.email || 'Your calendar';
  document.querySelector('#profileAvatar').textContent = user?.displayName?.[0]?.toUpperCase() || 'S';
  document.querySelector('#authTopButton').textContent = user?.displayName?.[0]?.toUpperCase() || 'S';
  document.querySelector('#profileName').textContent = signedIn ? name : 'Sign in with Google';
  document.querySelector('#profileStatus').textContent = signedIn ? user.email || 'Synced with Firebase' : 'Save your calendar across devices';
  document.querySelector('#profileAction').textContent = signedIn ? '↪' : '↗';
  authButton.setAttribute('aria-label', signedIn ? `Sign out ${name}` : 'Sign in with Google');
  googleSyncButton.textContent = signedIn ? 'Sign out' : 'Sign in with Google';
}

function firebaseConfigIsReady(config) {
  return Boolean(config && ['apiKey', 'authDomain', 'projectId', 'appId', 'messagingSenderId'].every((key) =>
    typeof config[key] === 'string' && config[key].trim() && !config[key].startsWith('YOUR_')
  ));
}

function loadFirebaseScript(source) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = source;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Failed to load Firebase SDK: ${source}`));
    document.head.append(script);
  });
}

async function initializeFirebase() {
  const config = window.SUNDAY_FIREBASE_CONFIG;
  if (!firebaseConfigIsReady(config)) return;

  const version = '11.10.0';
  const baseUrl = `https://www.gstatic.com/firebasejs/${version}`;
  try {
    const services = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'];
    firebaseStorageReady = typeof config.storageBucket === 'string' &&
      config.storageBucket.trim() && !config.storageBucket.startsWith('YOUR_');
    if (firebaseStorageReady) services.push('firebase-storage-compat.js');
    for (const service of services) {
      await loadFirebaseScript(`${baseUrl}/${service}`);
    }
    const app = window.firebase.initializeApp(config);
    firebaseAuth = app.auth();
    firebaseDb = app.firestore();
    firebaseStorage = firebaseStorageReady ? app.storage() : null;
    firebaseReady = true;
    firebaseStatus = 'ready';

    try {
      await firebaseAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL);
    } catch (error) {
      console.error('Could not persist Firebase sign-in.', error);
      showToast('Sign-in may not persist after closing this browser.');
    }

    firebaseAuth.onAuthStateChanged(handleAuthStateChange, (error) => {
      console.error('Firebase sign-in state could not be read.', error);
      showToast('Could not check your Google sign-in status.');
    });
  } catch (error) {
    firebaseStatus = 'unavailable';
    console.error('Firebase could not be initialized.', error);
    showToast('Firebase could not load. Check your network and configuration.');
  }
}

function handleAuthStateChange(user) {
  authGeneration += 1;
  stopWatchingCloudEvents?.();
  stopWatchingCloudEvents = null;
  cloudUser = user;
  setAuthUi(user);
  clearWallpaper();

  if (!user) {
    events = readStoredEvents();
    showGuestWallpaper();
    renderCalendar();
    return;
  }

  const cachedUserEvents = readStoredEvents(eventStorageKey(user.uid));
  events = cachedUserEvents;
  renderCalendar();
  if (firebaseStorageReady) {
    loadCloudWallpaper(user.uid, authGeneration);
  } else {
    showAccountLocalWallpaper(user.uid);
  }

  const eventsRef = firebaseDb.collection('users').doc(user.uid).collection('events');
  stopWatchingCloudEvents = eventsRef.onSnapshot((snapshot) => {
    if (snapshot.empty && !migratedUsers.has(user.uid)) {
      migratedUsers.add(user.uid);
      const eventsToMigrate = cachedUserEvents.length ? cachedUserEvents : guestEvents;
      if (eventsToMigrate.length) {
        Promise.all(eventsToMigrate.map((event) => eventsRef.doc(event.id).set(event)))
          .catch((error) => {
            console.error('Could not migrate local events to Firebase.', error);
            showToast('Your saved events could not be copied to Firebase.');
          });
        return;
      }
    }
    events = snapshot.docs.map((document) => ({ ...document.data(), id: document.id })).filter(isValidEvent);
    saveEventsLocally(events, user.uid);
    renderCalendar();
  }, (error) => {
    console.error('Could not sync calendar events from Firebase.', error);
    showToast('Firebase could not load your events. Your local copy is still available.');
  });
}

async function signInOrOut() {
  if (!firebaseReady) {
    const message = firebaseStatus === 'unavailable'
      ? 'Firebase is not available. Check the Firebase configuration and network.'
      : 'Add your Firebase web config to firebase-config.js to enable Google sign-in.';
    showToast(message);
    return;
  }

  try {
    if (cloudUser) {
      await firebaseAuth.signOut();
      showToast('You are signed out. Your local calendar is still here.');
      return;
    }
    const provider = new window.firebase.auth.GoogleAuthProvider();
    await firebaseAuth.signInWithPopup(provider);
    showToast('Signed in. Your calendar is syncing.');
  } catch (error) {
    console.error('Google sign-in failed.', error);
    if (error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
      showToast(error.code === 'auth/unauthorized-domain'
        ? 'Add this site to Firebase Authentication’s authorized domains.'
        : 'Google sign-in failed. Check Firebase Authentication setup.');
    }
  }
}

function applyWallpaper(url) {
  calendarPaper.style.setProperty('--wallpaper', `url("${url}")`);
  calendarPaper.classList.add('has-wallpaper');
}

function clearWallpaper() {
  calendarPaper.style.removeProperty('--wallpaper');
  calendarPaper.classList.remove('has-wallpaper');
}

function showGuestWallpaper() {
  let guestWallpaper = null;
  try {
    guestWallpaper = localStorage.getItem(wallpaperStorageKey());
  } catch (error) {
    console.error('Could not read the local calendar background.', error);
  }
  if (guestWallpaper?.startsWith('data:image/')) applyWallpaper(guestWallpaper);
  else clearWallpaper();
}

function showAccountLocalWallpaper(uid) {
  let wallpaper = null;
  try {
    wallpaper = localStorage.getItem(wallpaperStorageKey(uid));
  } catch (error) {
    console.error('Could not read the account background from this browser.', error);
  }
  if (wallpaper?.startsWith('data:image/')) applyWallpaper(wallpaper);
  else showGuestWallpaper();
}

async function saveWallpaperToCloud(uid, file) {
  if (!firebaseStorageReady || !firebaseStorage) return;
  try {
    const imageRef = firebaseStorage.ref(`users/${uid}/calendar-background`);
    await imageRef.put(file, { contentType: file.type || 'image/jpeg' });
    const url = await imageRef.getDownloadURL();
    if (cloudUser?.uid === uid) {
      applyWallpaper(url);
      showToast('Your background is saved to your account.');
    }
  } catch (error) {
    console.error('Could not upload calendar background to Firebase Storage.', error);
    showToast('Background saved here, but Firebase Storage could not sync it.');
  }
}

async function loadCloudWallpaper(uid, generation) {
  let userWallpaper = null;
  try {
    userWallpaper = localStorage.getItem(wallpaperStorageKey(uid));
  } catch (error) {
    console.error('Could not read the cached account background.', error);
  }
  if (userWallpaper?.startsWith('data:image/') || userWallpaper?.startsWith('https://firebasestorage.googleapis.com/')) {
    applyWallpaper(userWallpaper);
  }
  try {
    const imageRef = firebaseStorage.ref(`users/${uid}/calendar-background`);
    const url = await imageRef.getDownloadURL();
    if (generation !== authGeneration || cloudUser?.uid !== uid) return;
    applyWallpaper(url);
    try {
      localStorage.setItem(wallpaperStorageKey(uid), url);
    } catch (cacheError) {
      console.error('Could not cache the account background locally.', cacheError);
    }
  } catch (error) {
    if (generation !== authGeneration || cloudUser?.uid !== uid) return;
    if (error.code === 'storage/object-not-found') {
      let guestWallpaper = null;
      try {
        guestWallpaper = localStorage.getItem(wallpaperStorageKey());
      } catch (storageError) {
        console.error('Could not read the local background for migration.', storageError);
      }
      if (guestWallpaper?.startsWith('data:image/')) {
        try {
          const image = await fetch(guestWallpaper);
          await saveWallpaperToCloud(uid, await image.blob());
        } catch (uploadError) {
          console.error('Could not migrate the local background to Firebase Storage.', uploadError);
          showToast('Your background could not be copied to Firebase Storage.');
        }
      }
      return;
    }
    console.error('Could not load calendar background from Firebase Storage.', error);
    showToast('Firebase Storage could not load your background.');
  }
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatMonth(date) {
  return new Intl.DateTimeFormat(undefined, { month: 'long' }).format(date);
}

function renderCalendar(animate = false) {
  const year = displayedMonth.getFullYear();
  const month = displayedMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const gridStart = new Date(year, month, 1 - firstDay.getDay());
  const monthLabel = formatMonth(displayedMonth);

  monthTitle.textContent = `${monthLabel} ${year}`;
  paperMonth.textContent = monthLabel;
  paperYear.textContent = year;
  todayPill.hidden = !(year === today.getFullYear() && month === today.getMonth());
  calendarGrid.replaceChildren();

  for (let index = 0; index < 42; index += 1) {
    const cellDate = new Date(gridStart);
    cellDate.setDate(gridStart.getDate() + index);
    const key = dateKey(cellDate);
    const dayEvents = events.filter((event) => event.date === key);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'day-cell';
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-label', `${new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(cellDate)}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}` : ''}`);
    if (cellDate.getMonth() !== month) cell.classList.add('outside-month');
    if (dateKey(cellDate) === dateKey(today)) cell.classList.add('is-today');

    const number = document.createElement('span');
    number.className = 'day-number';
    number.textContent = cellDate.getDate();
    cell.append(number);

    if (dayEvents.length > 0) {
      const event = dayEvents[0];
      const label = document.createElement('span');
      label.className = 'event-label';
      label.textContent = event.title;
      cell.append(label);
      if (dayEvents.length > 1) {
        const dots = document.createElement('span');
        dots.className = 'event-dots';
        dayEvents.slice(0, 3).forEach((item) => {
          const dot = document.createElement('i');
          dot.className = `event-dot ${item.color === 'green' ? '' : item.color}`;
          dots.append(dot);
        });
        cell.append(dots);
      } else {
        const dot = document.createElement('i');
        dot.className = `event-dots event-dot ${event.color === 'green' ? '' : event.color}`;
        cell.append(dot);
      }
    }

    cell.addEventListener('click', () => openEventDialog(key));
    calendarGrid.append(cell);
  }

  renderUpcomingEvents();
  if (animate) {
    calendarPaper.classList.remove('turning');
    void calendarPaper.offsetWidth;
    calendarPaper.classList.add('turning');
  }
}

function renderUpcomingEvents() {
  const upcoming = events
    .filter((event) => event.date >= dateKey(today))
    .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))
    .slice(0, 2);
  upNextList.replaceChildren();

  if (upcoming.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-events';
    empty.textContent = 'Nothing on the calendar just yet. Make a little plan?';
    upNextList.append(empty);
    return;
  }

  upcoming.forEach((event) => {
    const date = new Date(`${event.date}T12:00:00`);
    const row = document.createElement('div');
    row.className = 'event-row';
    const dateBlock = document.createElement('span');
    dateBlock.className = 'event-date';
    dateBlock.innerHTML = `${date.getDate()}<small>${new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date)}</small>`;
    const stripe = document.createElement('i');
    stripe.className = `event-stripe ${event.color === 'green' ? '' : event.color}`;
    const details = document.createElement('span');
    details.className = 'event-details';
    const title = document.createElement('strong');
    title.textContent = event.title;
    const time = document.createElement('small');
    time.textContent = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(`${event.date}T${event.time}`));
    details.append(title, time);
    row.append(dateBlock, stripe, details);
    upNextList.append(row);
  });
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove('visible'), 3200);
}

function openEventDialog(date = dateKey(today)) {
  eventForm.reset();
  eventForm.elements.date.value = date;
  eventDialog.showModal();
  eventForm.elements.title.focus();
}

document.querySelector('#previousMonth').addEventListener('click', () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() - 1, 1);
  renderCalendar(true);
});
document.querySelector('#nextMonth').addEventListener('click', () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
  renderCalendar(true);
});
document.querySelector('#todayButton').addEventListener('click', () => {
  displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCalendar(true);
});
document.querySelector('#newEventButton').addEventListener('click', () => openEventDialog());
document.querySelector('#addCalendarEvent').addEventListener('click', () => openEventDialog());
document.querySelector('#seeAllButton').addEventListener('click', () => {
  displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCalendar(true);
  showToast('Your upcoming plans are shown on the calendar.');
});
document.querySelector('#closeEventButton').addEventListener('click', () => eventDialog.close());
document.querySelector('#cancelEventButton').addEventListener('click', () => eventDialog.close());

eventForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const formData = new FormData(eventForm);
  const newEvent = {
    id: makeEventId(),
    title: String(formData.get('title')).trim(),
    date: String(formData.get('date')),
    time: String(formData.get('time')),
    color: String(formData.get('color')),
  };
  if (!newEvent.title || !/^\d{4}-\d{2}-\d{2}$/.test(newEvent.date)) {
    showToast('Add an event name and a valid date.');
    return;
  }
  const nextEvents = [...events, newEvent];
  events = nextEvents;
  const savedLocally = saveEventsLocally(nextEvents);
  displayedMonth = new Date(`${newEvent.date}T12:00:00`);
  displayedMonth.setDate(1);
  eventDialog.close();
  renderCalendar(true);
  if (cloudUser && firebaseReady) {
    firebaseDb.collection('users').doc(cloudUser.uid).collection('events').doc(newEvent.id).set(newEvent)
      .then(() => showToast('A little plan, synced.'))
      .catch((error) => {
        console.error('Could not save event to Firebase.', error);
        showToast('Event saved here, but Firebase could not sync it.');
      });
  } else if (savedLocally) {
    showToast('A little plan, saved.');
  }
});

document.querySelector('#wallpaperButton').addEventListener('click', () => document.querySelector('#wallpaperInput').click());
document.querySelector('#wallpaperInput').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Choose an image file to set your calendar background.');
    event.target.value = '';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showToast('Choose an image smaller than 5 MB.');
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.addEventListener('load', () => {
    if (typeof reader.result !== 'string') {
      showToast('That image could not be loaded.');
      return;
    }
    applyWallpaper(reader.result);
    try {
      localStorage.setItem(wallpaperStorageKey(cloudUser?.uid), reader.result);
    } catch (error) {
      console.error('Could not save calendar background locally.', error);
      showToast('Background applied, but could not be saved in this browser.');
    }
    if (cloudUser && firebaseStorageReady) {
      saveWallpaperToCloud(cloudUser.uid, file);
    } else {
      showToast(cloudUser
        ? 'Background saved in this browser; Firebase Storage is not enabled.'
        : 'A fresh new mood for your calendar.');
    }
  });
  reader.addEventListener('error', () => showToast('That image could not be read.'));
  reader.readAsDataURL(file);
});

try {
  const savedWallpaper = localStorage.getItem(wallpaperStorageKey());
  if (savedWallpaper?.startsWith('data:image/')) {
    applyWallpaper(savedWallpaper);
  }
} catch (error) {
  console.error('Could not read saved calendar background.', error);
}

function openFocus() {
  focusOverlay.classList.add('open');
  focusOverlay.setAttribute('aria-hidden', 'false');
  document.querySelector('#closeFocusButton').focus();
}

function closeFocus() {
  focusOverlay.classList.remove('open');
  focusOverlay.setAttribute('aria-hidden', 'true');
}

document.querySelector('#focusNavButton').addEventListener('click', openFocus);
document.querySelector('#startFocusButton').addEventListener('click', openFocus);
document.querySelector('#closeFocusButton').addEventListener('click', closeFocus);
focusOverlay.addEventListener('click', (event) => {
  if (event.target === focusOverlay || event.target.classList.contains('focus-overlay-backdrop')) closeFocus();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && focusOverlay.classList.contains('open')) closeFocus();
});

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

function renderTimer() {
  timerDisplay.textContent = formatTime(timerRemaining);
  timerProgress.style.width = `${((timerDuration - timerRemaining) / timerDuration) * 100}%`;
  timerStartButton.innerHTML = timerInterval ? 'Pause for a moment <span>Ⅱ</span>' : 'Start focusing <span>→</span>';
}

function playChime() {
  if (!soundEnabled) return;
  try {
    audioContext ??= new window.AudioContext();
    if (audioContext.state === 'suspended') audioContext.resume();
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const startAt = audioContext.currentTime + index * 0.22;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.12, startAt + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.65);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.7);
    });
  } catch (error) {
    console.error('Could not play timer chime.', error);
    showToast('Sound could not be played in this browser.');
  }
}

function setTimerRunning(isRunning) {
  timerStartButton.innerHTML = isRunning ? 'Pause for a moment <span>Ⅱ</span>' : 'Start focusing <span>→</span>';
  document.querySelectorAll('.timer-presets button').forEach((button) => { button.disabled = isRunning; });
  if (isRunning) {
    timerInterval = window.setInterval(() => {
      timerRemaining = Math.max(0, timerRemaining - 1);
      renderTimer();
      if (timerRemaining === 0) {
        window.clearInterval(timerInterval);
        timerInterval = null;
        setTimerRunning(false);
        playChime();
        showToast('Beautiful work. Your focus session is complete.');
      }
    }, 1000);
  } else if (timerInterval) {
    window.clearInterval(timerInterval);
    timerInterval = null;
  }
}

timerStartButton.addEventListener('click', () => {
  if (timerInterval) {
    setTimerRunning(false);
    return;
  }
  if (timerRemaining === 0) timerRemaining = timerDuration;
  setTimerRunning(true);
  renderTimer();
});
document.querySelector('#timerResetButton').addEventListener('click', () => {
  setTimerRunning(false);
  timerRemaining = timerDuration;
  renderTimer();
});
document.querySelectorAll('.timer-presets button').forEach((button) => {
  button.addEventListener('click', () => {
    if (timerInterval) return;
    document.querySelector('.timer-presets .selected')?.classList.remove('selected');
    button.classList.add('selected');
    timerDuration = Number(button.dataset.minutes) * 60;
    timerRemaining = timerDuration;
    renderTimer();
  });
});
soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  soundToggle.setAttribute('aria-label', soundEnabled ? 'Turn timer sounds off' : 'Turn timer sounds on');
  soundToggle.title = soundEnabled ? 'Timer sound on' : 'Timer sound off';
  document.querySelector('#timerSoundNote').textContent = soundEnabled
    ? 'A gentle chime will let you know when time is up.'
    : 'Sound is off. Turn on the speaker above for a gentle chime.';
  showToast(soundEnabled ? 'Timer sound is on.' : 'Timer sound is off.');
});

authButton.addEventListener('click', signInOrOut);
googleSyncButton.addEventListener('click', signInOrOut);
document.querySelector('#authTopButton').addEventListener('click', signInOrOut);

renderCalendar();
renderTimer();
setAuthUi(null);
initializeFirebase();
