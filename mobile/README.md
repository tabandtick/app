# Tab & Tick for iPhone and Android

An Expo app (SDK 58) that shows Tab & Tick (tabandtick.com) full screen, with what only
an app can do. Everything else is the website's own code, so it changes as the website
does, without a new app.

- **Signing in.** Google won't sign in inside an app's view of a page, so the page asks
  the app (`inApp` in `../auth.js`) to open Google's page in the phone's browser. Google
  sends it back to `tabandtick.com/signed-in/`, which hands the one-time code on to the
  app (`tabandtick://signed-in`), and so to the page, which swaps it at the server as
  the website does. The code is useless without the page's own secret (PKCE).
- **Share to Tab & Tick.** Sharing a link or some text from another app (Safari, Notes,
  Mail...) adds it as a task, in the list on screen: named by the page's title or the
  text's first line, with the link in its notes (`expo-share-intent`, then `addFromShare`
  in `../tasks.js`, once the page has said it's ready).
- **Links** away from the app itself (help, privacy, other sites) open in the phone's
  browser.

## Building

Built and sent to the stores by EAS, under the Startbook Expo account, as Startbook's app
is (`eas.json`):

    npm install
    eas build --profile preview --platform android    # an .apk to try
    eas build --platform all --auto-submit             # to TestFlight and Play's internal track

`EXPO_PUBLIC_SITE` points it at another copy of the site, such as a local one.
