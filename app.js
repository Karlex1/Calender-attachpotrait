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
const authTopButton = document.querySelector('#authTopButton');
const settingsDialog = document.querySelector('#settingsDialog');
const eventSourceSelect = document.querySelector('#eventSourceSelect');
const themeSelect = document.querySelector('#themeSelect');
const monthImageUrlInput = document.querySelector('#monthImageUrl');
const connectGoogleCalendarButton = document.querySelector('#connectGoogleCalendarButton');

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
let activeEventSource = 'firebase';
let googleCalendarAccessToken = null;
let googleCalendarEvents = [];
let googleCalendarRequestId = 0;
let monthWallpapers = {};
let activeTheme = 'light';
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
let firebaseEvents = guestEvents;
let events = firebaseEvents;

function eventStorageKey(uid) {
  return uid ? `sunday-events:${uid}` : 'sunday-events';
}

function eventSourceStorageKey(uid) {
  return uid ? `sunday-event-source:${uid}` : 'sunday-event-source';
}

function wallpaperStorageKey(uid) {
  return uid ? `sunday-wallpaper:${uid}` : 'sunday-wallpaper';
}

function monthWallpaperStorageKey(uid) {
  return uid ? `sunday-month-wallpapers:${uid}` : 'sunday-month-wallpapers';
}

function themeStorageKey(uid) {
  return uid ? `sunday-theme:${uid}` : 'sunday-theme';
}

function readMonthWallpapers(uid = cloudUser?.uid) {
  try {
    const stored = JSON.parse(localStorage.getItem(monthWallpaperStorageKey(uid)) || '{}');
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch (error) {
    console.error('Could not read saved month images.', error);
    showToast('Saved month images could not be loaded.');
    return {};
  }
}

function readEventSource(uid = cloudUser?.uid) {
  try {
    return localStorage.getItem(eventSourceStorageKey(uid)) === 'google' ? 'google' : 'firebase';
  } catch (error) {
    console.error('Could not read the calendar source preference.', error);
    return 'firebase';
  }
}

function readTheme(uid = cloudUser?.uid) {
  try {
    return localStorage.getItem(themeStorageKey(uid)) === 'dark' ? 'dark' : 'light';
  } catch (error) {
    console.error('Could not read the theme preference.', error);
    return 'light';
  }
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

monthWallpapers = readMonthWallpapers();

function setAvatar(element, user) {
  const initial = user?.displayName?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || 'S';
  element.replaceChildren();
  if (!user?.photoURL) {
    element.textContent = initial;
    return;
  }

  const image = document.createElement('img');
  image.src = user.photoURL;
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    if (!image.isConnected) return;
    element.replaceChildren();
    element.textContent = initial;
  }, { once: true });
  element.append(image);
}

function setAuthUi(user) {
  const signedIn = Boolean(user);
  const name = user?.displayName || user?.email || 'Your calendar';
  setAvatar(document.querySelector('#profileAvatar'), user);
  setAvatar(authTopButton, user);
  setAvatar(document.querySelector('#settingsAvatar'), user);
  document.querySelector('#profileName').textContent = signedIn ? name : 'Sign in with Google';
  document.querySelector('#profileStatus').textContent = signedIn ? user.email || 'Manage your calendar' : 'Save your calendar across devices';
  document.querySelector('#profileAction').textContent = signedIn ? '⚙' : '↗';
  document.querySelector('#settingsName').textContent = name;
  document.querySelector('#settingsEmail').textContent = user?.email || '';
  authButton.setAttribute('aria-label', signedIn ? `Open settings for ${name}` : 'Sign in with Google');
  authTopButton.setAttribute('aria-label', signedIn ? `Open settings for ${name}` : 'Sign in with Google');
  googleSyncButton.textContent = signedIn ? 'Account settings' : 'Sign in with Google';
}

function firebaseConfigIsReady(config) {
  return Boolean(config && ['apiKey', 'authDomain', 'projectId', 'appId', 'messagingSenderId'].every((key) =>
    typeof config[key] === 'string' && config[key].trim() && !config[key].startsWith('YOUR_')
  ));
}

function firestoreErrorMessage(error) {
  switch (error?.code) {
    case 'permission-denied':
      return 'Firestore denied access. Publish firestore.rules and verify you are signed into the expected account.';
    case 'failed-precondition':
      return 'Create a Firestore database for this Firebase project before syncing events.';
    case 'unavailable':
      return 'Firestore is unavailable. Check your connection and Firebase project status.';
    case 'unauthenticated':
      return 'Your Firebase sign-in expired. Sign in again to sync events.';
    default:
      return `Firestore request failed${error?.code ? ` (${error.code})` : ''}. Check the database setup and security rules.`;
  }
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
  googleCalendarAccessToken = null;
  googleCalendarRequestId += 1;
  cloudUser = user;
  activeEventSource = user ? readEventSource(user.uid) : 'firebase';
  monthWallpapers = readMonthWallpapers(user?.uid);
  activeTheme = readTheme(user?.uid);
  applyTheme(activeTheme);
  setAuthUi(user);
  clearWallpaper();
  syncSettingsUi();

  if (!user) {
    firebaseEvents = readStoredEvents();
    events = firebaseEvents;
    applyCurrentMonthWallpaper();
    renderCalendar();
    return;
  }

  const cachedUserEvents = readStoredEvents(eventStorageKey(user.uid));
  firebaseEvents = cachedUserEvents;
  events = activeEventSource === 'firebase' ? firebaseEvents : [];
  renderCalendar();
  if (firebaseStorageReady) {
    loadCloudWallpaper(user.uid, authGeneration);
  } else {
    applyCurrentMonthWallpaper();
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
            showToast(`${firestoreErrorMessage(error)} Your saved events remain in this browser.`);
          });
        return;
      }
    }
    firebaseEvents = snapshot.docs.map((document) => ({ ...document.data(), id: document.id })).filter(isValidEvent);
    saveEventsLocally(firebaseEvents, user.uid);
    if (activeEventSource === 'firebase') events = firebaseEvents;
    renderCalendar();
  }, (error) => {
    console.error('Could not sync calendar events from Firebase.', error);
    showToast(`${firestoreErrorMessage(error)} Your local copy is still available.`);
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
      const messages = {
        'auth/configuration-not-found': 'Set up Firebase Authentication for this project in the Firebase Console.',
        'auth/operation-not-allowed': 'Enable Google in Firebase Authentication sign-in providers.',
        'auth/unauthorized-domain': `Add ${window.location.hostname} to Firebase Authentication’s authorized domains.`,
        'auth/invalid-api-key': 'The Firebase web API key is invalid. Check firebase-config.js.',
      };
      showToast(messages[error.code] || `Google sign-in failed${error.code ? ` (${error.code})` : ''}. Check Firebase Authentication setup.`);
    }
  }
}

function currentMonthKey() {
  return `${displayedMonth.getFullYear()}-${String(displayedMonth.getMonth() + 1).padStart(2, '0')}`;
}

function applyTheme(theme) {
  activeTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = activeTheme;
  if (themeSelect) themeSelect.value = activeTheme;
}

function setTheme(theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(themeStorageKey(cloudUser?.uid), activeTheme);
  } catch (error) {
    console.error('Could not save the theme preference.', error);
    showToast('The theme preference could not be saved.');
  }
}

function syncSettingsUi(refreshMonthImage = false) {
  if (!eventSourceSelect) return;
  eventSourceSelect.value = activeEventSource;
  themeSelect.value = activeTheme;
  document.querySelector('#calendarSourceBadge').textContent =
    activeEventSource === 'google' ? 'Google Calendar' : 'Sunday events';
  document.querySelector('#calendarSourceHelp').textContent =
    activeEventSource === 'google'
      ? 'Google Calendar is read-only. Connect or reconnect to load your primary calendar.'
      : 'Your Sunday events are stored in your Firebase account.';
  connectGoogleCalendarButton.textContent = googleCalendarAccessToken
    ? 'Refresh Google Calendar access'
    : 'Connect Google Calendar';
  document.querySelector('#monthImageTarget').textContent = formatMonth(displayedMonth);
  if (refreshMonthImage || !settingsDialog.open) {
    monthImageUrlInput.value = monthWallpapers[currentMonthKey()] || '';
  }
  document.querySelector('#newEventButton').hidden = activeEventSource === 'google';
  document.querySelector('#addCalendarEvent').hidden = activeEventSource === 'google';
}

function openUserPortal() {
  if (!cloudUser) {
    void signInOrOut();
    return;
  }
  syncSettingsUi(true);
  if (!settingsDialog.open) settingsDialog.showModal();
}

function setEventSource(source) {
  if (source === 'google' && !cloudUser) {
    eventSourceSelect.value = 'firebase';
    showToast('Sign in before connecting Google Calendar.');
    return;
  }

  activeEventSource = source === 'google' ? 'google' : 'firebase';
  try {
    localStorage.setItem(eventSourceStorageKey(cloudUser?.uid), activeEventSource);
  } catch (error) {
    console.error('Could not save the calendar source preference.', error);
    showToast('The calendar source preference could not be saved.');
  }

  events = activeEventSource === 'firebase' ? firebaseEvents : googleCalendarEvents;
  syncSettingsUi();
  renderCalendar();
  if (activeEventSource === 'google') {
    if (googleCalendarAccessToken) {
      void loadGoogleCalendarEvents();
    } else {
      showToast('Connect Google Calendar in account settings to load events.');
    }
  }
}

async function connectGoogleCalendar() {
  const user = firebaseAuth?.currentUser;
  if (!cloudUser || !user) {
    showToast('Sign in with Google before connecting your calendar.');
    return;
  }

  connectGoogleCalendarButton.disabled = true;
  const provider = new window.firebase.auth.GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/calendar.events.readonly');
  provider.setCustomParameters({ prompt: 'consent' });
  try {
    const result = await user.reauthenticateWithPopup(provider);
    if (firebaseAuth.currentUser?.uid !== user.uid) {
      throw new Error('The signed-in account changed. Reopen account settings and try again.');
    }
    const credential = window.firebase.auth.GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not grant Calendar access. Please approve the read-only permission.');
    }

    googleCalendarAccessToken = credential.accessToken;
    activeEventSource = 'google';
    try {
      localStorage.setItem(eventSourceStorageKey(user.uid), activeEventSource);
    } catch (error) {
      console.error('Could not save the calendar source preference.', error);
    }
    googleCalendarEvents = [];
    events = googleCalendarEvents;
    syncSettingsUi();
    renderCalendar();
    await loadGoogleCalendarEvents();
  } catch (error) {
    console.error('Could not connect Google Calendar.', error);
    const messages = {
      'auth/unauthorized-domain': `Add ${window.location.hostname} to Firebase Authentication’s authorized domains.`,
      'auth/popup-blocked': 'Allow popups for this site to connect Google Calendar.',
      'auth/popup-closed-by-user': 'Google Calendar was not connected.',
      'auth/cancelled-popup-request': 'Google Calendar connection was cancelled.',
    };
    showToast(messages[error.code] || error.message || 'Google Calendar could not be connected.');
  } finally {
    connectGoogleCalendarButton.disabled = false;
  }
}

async function loadGoogleCalendarEvents() {
  if (activeEventSource !== 'google' || !googleCalendarAccessToken) return;
  const requestId = ++googleCalendarRequestId;
  const start = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), 1);
  const end = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
  const collectedEvents = [];
  let pageToken;

  try {
    do {
      const params = new URLSearchParams({
        timeMin: start.toISOString(),
        timeMax: end.toISOString(),
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '2500',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const response = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
        { headers: { Authorization: `Bearer ${googleCalendarAccessToken}` } },
      );
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error('Google Calendar returned an unreadable response.');
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          (payload.items !== undefined && !Array.isArray(payload.items))) {
        throw new Error('Google Calendar returned invalid event data.');
      }
      if (!response.ok) {
        if (response.status === 401) {
          googleCalendarAccessToken = null;
          syncSettingsUi();
          throw new Error('Google Calendar access expired. Reconnect from account settings.');
        }
        if (response.status === 403) {
          throw new Error('Enable the Google Calendar API and approve read-only Calendar access.');
        }
        throw new Error(payload.error?.message || `Google Calendar request failed (${response.status}).`);
      }
      collectedEvents.push(...(payload.items || []));
      pageToken = payload.nextPageToken;
    } while (pageToken && requestId === googleCalendarRequestId);

    if (requestId !== googleCalendarRequestId || activeEventSource !== 'google') return;
    googleCalendarEvents = collectedEvents
      .filter((item) => item.status !== 'cancelled' && typeof item.id === 'string' &&
        (item.start?.date || item.start?.dateTime))
      .map((item) => {
        const allDay = Boolean(item.start?.date);
        const startDate = allDay ? item.start.date : new Date(item.start.dateTime);
        if (!allDay && Number.isNaN(startDate.getTime())) return null;
        const time = allDay
          ? '00:00'
          : `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}`;
        return {
          id: `google-${item.id}`,
          title: item.summary || 'Busy',
          date: allDay ? item.start.date : dateKey(startDate),
          time,
          timeLabel: allDay
            ? 'All day'
            : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(startDate),
          color: 'green',
        };
      })
      .filter(Boolean)
      .filter(isValidEvent);
    events = googleCalendarEvents;
    renderCalendar();
  } catch (error) {
    if (requestId !== googleCalendarRequestId || activeEventSource !== 'google') return;
    console.error('Could not load Google Calendar events.', error);
    events = [];
    googleCalendarEvents = [];
    renderCalendar();
    showToast(error.message || 'Google Calendar events could not be loaded.');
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

function applyCurrentMonthWallpaper() {
  const monthWallpaper = monthWallpapers[currentMonthKey()];
  if (monthWallpaper) {
    applyWallpaper(monthWallpaper);
  } else if (cloudUser) {
    showAccountLocalWallpaper(cloudUser.uid);
  } else {
    showGuestWallpaper();
  }
}

function normalizeDriveImageUrl(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Enter a valid Google Drive sharing URL.');
  }
  if (url.hostname !== 'drive.google.com') {
    throw new Error('Use a sharing URL from drive.google.com.');
  }

  const fileId = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] || url.searchParams.get('id');
  if (!fileId || !/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    throw new Error('That Google Drive URL does not contain a valid file ID.');
  }
  return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(fileId)}`;
}

function persistMonthWallpapers() {
  try {
    localStorage.setItem(monthWallpaperStorageKey(cloudUser?.uid), JSON.stringify(monthWallpapers));
    return true;
  } catch (error) {
    console.error('Could not save month images.', error);
    showToast('The month image could not be saved in this browser.');
    return false;
  }
}

function applyDriveImageToMonth() {
  let imageUrl;
  try {
    imageUrl = normalizeDriveImageUrl(monthImageUrlInput.value);
  } catch (error) {
    showToast(error.message);
    return;
  }

  const targetMonth = currentMonthKey();
  const targetLabel = formatMonth(displayedMonth);
  const targetUid = cloudUser?.uid || null;
  const image = new Image();
  image.onload = () => {
    if ((cloudUser?.uid || null) !== targetUid) {
      showToast('The account changed before the image loaded. The image was not saved.');
      return;
    }
    monthWallpapers[targetMonth] = imageUrl;
    if (!persistMonthWallpapers()) return;
    if (currentMonthKey() === targetMonth) monthImageUrlInput.value = imageUrl;
    applyCurrentMonthWallpaper();
    showToast(`Drive image set for ${targetLabel}.`);
  };
  image.onerror = () => {
    if ((cloudUser?.uid || null) !== targetUid) return;
    showToast('Could not load that image. Check that Drive sharing is set to “Anyone with the link”.');
  };
  image.src = imageUrl;
}

function clearMonthImage() {
  delete monthWallpapers[currentMonthKey()];
  if (!persistMonthWallpapers()) return;
  monthImageUrlInput.value = '';
  applyCurrentMonthWallpaper();
  showToast(`Month image cleared for ${formatMonth(displayedMonth)}.`);
}

async function saveWallpaperToCloud(uid, file) {
  if (!firebaseStorageReady || !firebaseStorage) return;
  try {
    const imageRef = firebaseStorage.ref(`users/${uid}/calendar-background`);
    await imageRef.put(file, { contentType: file.type || 'image/jpeg' });
    const url = await imageRef.getDownloadURL();
    if (cloudUser?.uid === uid) {
      applyCurrentMonthWallpaper();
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
    applyCurrentMonthWallpaper();
  }
  try {
    const imageRef = firebaseStorage.ref(`users/${uid}/calendar-background`);
    const url = await imageRef.getDownloadURL();
    if (generation !== authGeneration || cloudUser?.uid !== uid) return;
    try {
      localStorage.setItem(wallpaperStorageKey(uid), url);
    } catch (cacheError) {
      console.error('Could not cache the account background locally.', cacheError);
    }
    applyCurrentMonthWallpaper();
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
  syncSettingsUi();
  applyCurrentMonthWallpaper();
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

    cell.addEventListener('click', () => {
      if (activeEventSource === 'google') {
        showToast('Google Calendar is read-only. Switch to Sunday events to add plans.');
      } else {
        openEventDialog(key);
      }
    });
    calendarGrid.append(cell);
  }

  renderUpcomingEvents();
  if (animate) {
    calendarPaper.classList.remove('turning');
    void calendarPaper.offsetWidth;
    calendarPaper.classList.add('turning');
    playPageTurn();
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
    empty.textContent = activeEventSource === 'google'
      ? googleCalendarAccessToken
        ? 'No events on your primary Google Calendar this month.'
        : 'Connect Google Calendar in account settings to load events.'
      : 'Nothing on the calendar just yet. Make a little plan?';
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
    time.textContent = event.timeLabel || new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(`${event.date}T${event.time}`));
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
  if (activeEventSource === 'google') {
    showToast('Google Calendar is read-only. Switch to Sunday events to add plans.');
    return;
  }
  eventForm.reset();
  eventForm.elements.date.value = date;
  eventDialog.showModal();
  eventForm.elements.title.focus();
}

document.querySelector('#previousMonth').addEventListener('click', () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() - 1, 1);
  renderCalendar(true);
  if (activeEventSource === 'google') void loadGoogleCalendarEvents();
});
document.querySelector('#nextMonth').addEventListener('click', () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
  renderCalendar(true);
  if (activeEventSource === 'google') void loadGoogleCalendarEvents();
});
document.querySelector('#todayButton').addEventListener('click', () => {
  displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCalendar(true);
  if (activeEventSource === 'google') void loadGoogleCalendarEvents();
});
document.querySelector('#newEventButton').addEventListener('click', () => openEventDialog());
document.querySelector('#addCalendarEvent').addEventListener('click', () => openEventDialog());
document.querySelector('#seeAllButton').addEventListener('click', () => {
  displayedMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCalendar(true);
  if (activeEventSource === 'google') void loadGoogleCalendarEvents();
  showToast('Your upcoming plans are shown on the calendar.');
});
document.querySelector('#closeEventButton').addEventListener('click', () => eventDialog.close());
document.querySelector('#cancelEventButton').addEventListener('click', () => eventDialog.close());

eventForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const formData = new FormData(eventForm);
  if (activeEventSource === 'google') {
    showToast('Google Calendar is read-only. Switch to Sunday events to add plans.');
    return;
  }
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
  const nextEvents = [...firebaseEvents, newEvent];
  firebaseEvents = nextEvents;
  events = firebaseEvents;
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
        showToast(`${firestoreErrorMessage(error)} Your event was saved in this browser.`);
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
    try {
      localStorage.setItem(wallpaperStorageKey(cloudUser?.uid), reader.result);
    } catch (error) {
      console.error('Could not save calendar background locally.', error);
      showToast('Background applied, but could not be saved in this browser.');
    }
    applyCurrentMonthWallpaper();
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

applyCurrentMonthWallpaper();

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

function playPageTurn() {
  if (!soundEnabled) return;
  try {
    audioContext ??= new window.AudioContext();
    if (audioContext.state === 'suspended') audioContext.resume();

    const duration = 0.32;
    const sampleCount = Math.ceil(audioContext.sampleRate * duration);
    const noiseBuffer = audioContext.createBuffer(1, sampleCount, audioContext.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    for (let index = 0; index < sampleCount; index += 1) {
      samples[index] = (Math.random() * 2 - 1) * (1 - index / sampleCount);
    }

    const startAt = audioContext.currentTime;
    const source = audioContext.createBufferSource();
    const filter = audioContext.createBiquadFilter();
    const gain = audioContext.createGain();
    source.buffer = noiseBuffer;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, startAt);
    filter.frequency.exponentialRampToValueAtTime(650, startAt + duration);
    filter.Q.value = 0.7;
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(0.04, startAt + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioContext.destination);
    source.start(startAt);
    source.stop(startAt + duration);
  } catch (error) {
    console.error('Could not play page-turn sound.', error);
    showToast('Sound could not be played in this browser.');
  }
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
  soundToggle.setAttribute('aria-label', soundEnabled ? 'Turn calendar and timer sounds off' : 'Turn calendar and timer sounds on');
  soundToggle.title = soundEnabled ? 'App sounds on' : 'App sounds off';
  document.querySelector('#timerSoundNote').textContent = soundEnabled
    ? 'Page turns make a soft paper sound; focus sessions end with a gentle chime.'
    : 'Sound is off. Turn on the speaker above to hear page turns and timer chimes.';
  showToast(soundEnabled ? 'App sounds are on.' : 'App sounds are off.');
});

document.querySelector('#closeSettingsButton').addEventListener('click', () => settingsDialog.close());
settingsDialog.addEventListener('click', (event) => {
  if (event.target === settingsDialog) settingsDialog.close();
});
document.querySelector('#settingsSignOutButton').addEventListener('click', async () => {
  settingsDialog.close();
  await signInOrOut();
});
eventSourceSelect.addEventListener('change', () => setEventSource(eventSourceSelect.value));
themeSelect.addEventListener('change', () => setTheme(themeSelect.value));
connectGoogleCalendarButton.addEventListener('click', connectGoogleCalendar);
document.querySelector('#applyMonthImageButton').addEventListener('click', applyDriveImageToMonth);
document.querySelector('#clearMonthImageButton').addEventListener('click', clearMonthImage);
authButton.addEventListener('click', openUserPortal);
googleSyncButton.addEventListener('click', openUserPortal);
authTopButton.addEventListener('click', openUserPortal);

activeTheme = readTheme();
applyTheme(activeTheme);
setAuthUi(null);
renderCalendar();
renderTimer();
initializeFirebase();
