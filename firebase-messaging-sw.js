/* AÏDABA MARKET - Notifications Firebase */

importScripts(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js"
);

importScripts(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js"
);

firebase.initializeApp({
  apiKey: "AIzaSyCP1CvMB-tKGpx-mSzd-x8IkU45Dz2gNUc",
  authDomain: "aidaba-market.firebaseapp.com",
  databaseURL: "https://aidaba-market-default-rtdb.firebaseio.com",
  projectId: "aidaba-market",
  storageBucket: "aidaba-market.firebasestorage.app",
  messagingSenderId: "451207374898",
  appId: "1:451207374898:web:dfb610e48972cf0252342b",
  measurementId: "G-KKSDJHVN2M"
});

const messaging = firebase.messaging();

/* Notifications en arrière-plan */

messaging.onBackgroundMessage((payload) => {

  // FCM affiche automatiquement les messages contenant notification.
  if (payload.notification) return;

  const data = payload.data || {};

  const title = data.title || "AÏDABA Market";

  const options = {
    body: data.body || "Vous avez reçu une nouvelle notification.",

    icon: "./icon-192.png",

    badge: "./icon-192.png",

    tag: data.notification_id || "aidaba-notification",

    data: {
      url: data.url || "./"
    }
  };

  return self.registration.showNotification(
    title,
    options
  );
});

/* Ouverture après clic sur notification */

self.addEventListener("notificationclick", (event) => {

  event.notification.close();

  const url = new URL(
    event.notification.data?.url || "./",
    self.location.origin
  ).href;

  event.waitUntil(
    clients.matchAll({
      type: "window",
      includeUncontrolled: true
    }).then(async (windows) => {

      for (const client of windows) {

        if (client.url.startsWith(self.location.origin)) {
          await client.focus();
          return;
        }
      }

      return clients.openWindow(url);

    })
  );

});
