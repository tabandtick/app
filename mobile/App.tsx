// Tab & Tick on iPhone and Android: the website (tabandtick.com), shown full screen, with
// what only an app can do. The page asks by message (see inApp in ../auth.js):
//   { type: 'signIn', id, url }  Google won't sign in inside an app's view of a page, so
//     its page opens in the phone's browser, until it comes back to tabandtick://signed-in
//     (by way of tabandtick.com/signed-in/); the page is answered with that address, or null.
// The app tells the page (tabandtickApp.tell) of what's come to it, once the page has
// said { type: 'ready' }:
//   { type: 'share', text, url, title }  something shared to Tab & Tick from another app
//   { type: 'needSiriKey' }  on iPhone, if the app has no key for Siri, which the page
//     then makes and sends: { type: 'siriKey', key } (null to forget it). Siri's own part,
//     "Hey Siri, add a task in Tab & Tick", is siri/AddTaskIntent.swift.
// Links away from the app itself (help, privacy, other sites) open in the phone's browser.
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useShareIntent } from 'expo-share-intent';
import { type ComponentType, type Ref, useEffect, useRef } from 'react';
import { BackHandler, Linking, Platform, StyleSheet, useColorScheme, View } from 'react-native';
import { WebView as NativeWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type { ShouldStartLoadRequest, WebViewNavigation, WebViewOpenWindowEvent } from 'react-native-webview/lib/WebViewTypes';

// react-native-webview 14 types its props as never (its class's P defaults to undefined)
type WebViewHandle = { goBack(): void; injectJavaScript(script: string): void };
const WebView = NativeWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const SITE = new URL(process.env.EXPO_PUBLIC_SITE || 'https://tabandtick.com/');
const SIGNED_IN = 'tabandtick://signed-in';
// Where Siri's key is kept, as siri/AddTaskIntent.swift reads it: readable once the
// phone has been unlocked since starting, so Siri can use it
const SIRI_KEY = { keychainService: 'tabandtick-siri', keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

// Set before the page's own scripts run: how it talks to the app
const BRIDGE = `window.tabandtickApp = {
  platform: ${JSON.stringify(Platform.OS)},
  version: ${JSON.stringify(Constants.expoConfig?.version || '')},
  post: function(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
}; true;`;

// The app itself: the site's front page, whatever follows # (a shared list's link)
function isApp(url: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === SITE.origin && (u.pathname === SITE.pathname || u.pathname === SITE.pathname + 'index.html');
  } catch {
    return false;
  }
}

function openOutside(url: string) {
  if (/^https?:/.test(url)) WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
  else if (/^(mailto|tel):/.test(url)) Linking.openURL(url).catch(() => {});
}

export default function App() {
  const web = useRef<WebViewHandle>(null);
  const back = useRef(false);
  const ready = useRef(false); // the page has shown its lists, so can be told things
  const waiting = useRef<object[]>([]);
  const dark = useColorScheme() === 'dark';
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();

  function tell(message: object) {
    if (!ready.current) {
      waiting.current.push(message);
      return;
    }
    web.current?.injectJavaScript(`window.tabandtickApp && tabandtickApp.tell(${JSON.stringify(message)}); true;`);
  }

  // Shared to Tab & Tick from another app
  useEffect(() => {
    if (!hasShareIntent) return;
    tell({ type: 'share', text: shareIntent.text || '', url: shareIntent.webUrl || '', title: shareIntent.meta?.title || '' });
    resetShareIntent();
  }, [hasShareIntent]);

  // Android's back: back in the page if it went somewhere, as a browser would
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!back.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => listener.remove();
  }, []);

  async function onMessage(event: WebViewMessageEvent) {
    let message: { type?: string; id?: string; url?: string; key?: string | null };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === 'ready') {
      ready.current = true;
      waiting.current.splice(0).forEach(tell);
      if (Platform.OS === 'ios' && !(await SecureStore.getItemAsync('key', SIRI_KEY).catch(() => null))) tell({ type: 'needSiriKey' });
    }
    if (message.type === 'siriKey' && Platform.OS === 'ios') {
      if (typeof message.key === 'string' && /^tt_[0-9a-f]{48}$/.test(message.key)) await SecureStore.setItemAsync('key', message.key, SIRI_KEY).catch(() => {});
      else if (message.key === null) await SecureStore.deleteItemAsync('key', SIRI_KEY).catch(() => {});
    }
    if (message.type === 'signIn' && typeof message.url === 'string' && message.url.startsWith('https://accounts.google.com/')) {
      let answer: string | null = null;
      try {
        const result = await WebBrowser.openAuthSessionAsync(message.url, SIGNED_IN);
        if (result.type === 'success') answer = result.url;
      } catch {
        answer = null;
      }
      web.current?.injectJavaScript(`window.tabandtickApp && tabandtickApp.answer(${JSON.stringify(message.id || '')}, ${JSON.stringify(answer)}); true;`);
    }
  }

  function onShouldStartLoadWithRequest(request: ShouldStartLoadRequest): boolean {
    if (request.isTopFrame === false || request.url === 'about:blank' || isApp(request.url)) return true;
    if (request.url.startsWith('tabandtick:')) return false;
    openOutside(request.url);
    return false;
  }

  return (
    <View style={[styles.page, { backgroundColor: dark ? '#1b1b1b' : '#f8fafd' }]}>
      <StatusBar style="auto" />
      <WebView
        ref={web}
        source={{ uri: SITE.href }}
        style={styles.page}
        injectedJavaScriptBeforeContentLoaded={BRIDGE}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        onOpenWindow={(event: WebViewOpenWindowEvent) => openOutside(event.nativeEvent.targetUrl)}
        setSupportMultipleWindows={false}
        onNavigationStateChange={(state: WebViewNavigation) => { back.current = state.canGoBack; }}
        onLoadStart={() => { ready.current = false; }}
        originWhitelist={['https://*', 'http://*']}
        // The page draws under the status bar and home indicator, and keeps clear of
        // them itself (viewport-fit=cover)
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        bounces={false}
        overScrollMode="never"
        // It focuses the task you're about to type in, as on a computer
        keyboardDisplayRequiresUserAction={false}
        allowsBackForwardNavigationGestures={false}
        pullToRefreshEnabled={false}
        domStorageEnabled
        webviewDebuggingEnabled={__DEV__}
        applicationNameForUserAgent={'TabAndTick/' + (Constants.expoConfig?.version || '')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
});
