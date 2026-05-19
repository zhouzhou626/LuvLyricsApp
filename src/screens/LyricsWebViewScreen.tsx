import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import { Colors } from '../constants/colors';
import {
  getWebViewLyricsCache,
  upsertWebViewLyricsCache,
  WebViewLyricsCacheEntry,
} from '../database/webviewLyricsCacheQueries';
import { usePlayerStore } from '../store/playerStore';
import { RootStackScreenProps } from '../types/navigation';

const MAX_CACHE_CHARS = 50 * 1024;

const buildSearchUrl = (title: string, artist?: string) => {
  const query = [title, artist, 'lyrics'].filter(Boolean).join(' ');
  return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
};

const normalizeMetadata = (value?: string) => value?.trim().toLowerCase() ?? '';

const isCacheStaleForSong = (
  entry: WebViewLyricsCacheEntry | null,
  title: string,
  artist?: string
) => {
  if (!entry) return false;

  return (
    normalizeMetadata(entry.songTitle) !== normalizeMetadata(title) ||
    normalizeMetadata(entry.songArtist) !== normalizeMetadata(artist)
  );
};

const formatCacheAge = (cachedAt: string) => {
  const cachedTime = new Date(cachedAt).getTime();
  if (Number.isNaN(cachedTime)) return 'previously';

  const diffDays = Math.max(0, Math.floor((Date.now() - cachedTime) / (24 * 60 * 60 * 1000)));
  if (diffDays === 0) return 'today';
  if (diffDays === 1) return '1 day ago';
  return `${diffDays} days ago`;
};

const EXTRACT_LYRICS_SCRIPT = `
(function() {
  try {
    var selected = '';
    if (window.getSelection) {
      selected = String(window.getSelection().toString() || '').trim();
    }

    var visibleText = selected || String(document.body && document.body.innerText || '').trim();
    var normalized = visibleText
      .replace(/\\r/g, '')
      .replace(/[\\t ]+/g, ' ')
      .replace(/\\n{3,}/g, '\\n\\n')
      .trim();

    var wasTruncated = normalized.length > ${MAX_CACHE_CHARS};
    var lyricsText = wasTruncated ? normalized.slice(0, ${MAX_CACHE_CHARS}) : normalized;

    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'LYRICS_EXTRACTED',
      lyricsText: lyricsText,
      sourceUrl: location.href,
      wasTruncated: wasTruncated,
      usedSelection: !!selected
    }));
  } catch (error) {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'LYRICS_EXTRACTION_ERROR',
      error: error && error.message ? error.message : 'Unable to extract text'
    }));
  }
})();
true;
`;

export const LyricsWebViewScreen: React.FC<RootStackScreenProps<'LyricsWebView'>> = ({
  navigation,
  route,
}) => {
  const { songId, title, artist } = route.params;
  const setMiniPlayerHidden = usePlayerStore(state => state.setMiniPlayerHidden);
  const webViewRef = useRef<WebView>(null);
  const initialUrl = useMemo(() => buildSearchUrl(title, artist), [title, artist]);
  const [cachedEntry, setCachedEntry] = useState<WebViewLyricsCacheEntry | null>(null);
  const [cachedTextVisible, setCachedTextVisible] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  const [status, setStatus] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setMiniPlayerHidden(true);
    return () => setMiniPlayerHidden(false);
  }, [setMiniPlayerHidden]);

  useEffect(() => {
    let isMounted = true;

    getWebViewLyricsCache(songId)
      .then((entry) => {
        if (isMounted) {
          setCachedEntry(entry);
        }
      })
      .catch((error) => {
        console.warn('[LyricsWebView] Failed to read cache', error);
      });

    return () => {
      isMounted = false;
    };
  }, [songId]);

  const cacheStale = useMemo(
    () => isCacheStaleForSong(cachedEntry, title, artist),
    [cachedEntry, title, artist]
  );

  const handleNavigationChange = useCallback((navState: WebViewNavigation) => {
    setCurrentUrl(navState.url);
  }, []);

  const saveExtractedText = useCallback(async (
    lyricsText: string,
    sourceUrl: string,
    wasTruncated?: boolean
  ) => {
    const trimmed = lyricsText.trim();

    if (!trimmed) {
      setStatus('No readable lyrics text found on this page.');
      return;
    }

    setIsSaving(true);
    try {
      const entry: WebViewLyricsCacheEntry = {
        songId,
        songTitle: title,
        songArtist: artist,
        sourceUrl,
        lyricsText: trimmed,
        cachedAt: new Date().toISOString(),
      };

      await Clipboard.setStringAsync(trimmed);
      await upsertWebViewLyricsCache(entry);
      setCachedEntry(entry);
      setCachedTextVisible(true);
      setStatus(wasTruncated ? 'Copied and cached first 50 KB of text.' : 'Copied and cached lyrics.');
    } catch (error) {
      console.error('[LyricsWebView] Failed to cache lyrics', error);
      setStatus('Failed to copy or cache lyrics.');
    } finally {
      setIsSaving(false);
    }
  }, [artist, songId, title]);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);

      if (data.type === 'LYRICS_EXTRACTED') {
        saveExtractedText(
          data.lyricsText ?? '',
          data.sourceUrl || currentUrl,
          Boolean(data.wasTruncated)
        );
      } else if (data.type === 'LYRICS_EXTRACTION_ERROR') {
        setStatus(data.error || 'Unable to extract text.');
      }
    } catch {
      setStatus('Unable to read extracted text.');
    }
  }, [currentUrl, saveExtractedText]);

  const handleExtract = useCallback(() => {
    setStatus(null);
    webViewRef.current?.injectJavaScript(EXTRACT_LYRICS_SCRIPT);
  }, []);

  const handleUseCached = useCallback(() => {
    setCachedTextVisible(true);
    setStatus(null);
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <Pressable onPress={() => navigation.goBack()} style={styles.headerButton}>
            <Ionicons name="chevron-back" size={26} color={Colors.textPrimary} />
          </Pressable>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle} numberOfLines={1}>Find Lyrics</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {artist ? `${title} - ${artist}` : title}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setLoadError(null);
              webViewRef.current?.reload();
            }}
            style={styles.headerButton}
          >
            <Ionicons name="refresh" size={22} color={Colors.textPrimary} />
          </Pressable>
        </View>

        {cachedEntry && !cachedTextVisible && (
          <View style={styles.cacheBanner}>
            <Ionicons name="archive-outline" size={18} color={Colors.warning} />
            <View style={styles.cacheBannerText}>
              <Text style={styles.cacheBannerTitle}>
                Cached lyrics saved {formatCacheAge(cachedEntry.cachedAt)}
              </Text>
              {cacheStale && (
                <Text style={styles.cacheBannerSubtitle}>
                  Song metadata changed since this cache was saved.
                </Text>
              )}
            </View>
            <Pressable style={styles.cacheButton} onPress={handleUseCached}>
              <Text style={styles.cacheButtonText}>Use</Text>
            </Pressable>
          </View>
        )}

        {loadError && cachedEntry && !cachedTextVisible && (
          <View style={styles.offlineBanner}>
            <Ionicons name="cloud-offline-outline" size={18} color={Colors.textPrimary} />
            <Text style={styles.offlineText} numberOfLines={2}>
              Offline fallback available from {formatCacheAge(cachedEntry.cachedAt)}.
            </Text>
            <Pressable style={styles.offlineButton} onPress={handleUseCached}>
              <Text style={styles.offlineButtonText}>Use cached lyrics</Text>
            </Pressable>
          </View>
        )}

        {cachedTextVisible && cachedEntry ? (
          <View style={styles.cachedPanel}>
            <View style={styles.cachedHeader}>
              <View style={styles.badge}>
                <Ionicons name="archive" size={14} color={Colors.textPrimary} />
                <Text style={styles.badgeText}>Cached copy</Text>
              </View>
              <Pressable onPress={() => setCachedTextVisible(false)} style={styles.cachedClose}>
                <Ionicons name="globe-outline" size={18} color={Colors.textPrimary} />
                <Text style={styles.cachedCloseText}>Live page</Text>
              </Pressable>
            </View>
            {cacheStale && (
              <View style={styles.staleWarning}>
                <Ionicons name="alert-circle-outline" size={16} color={Colors.warning} />
                <Text style={styles.staleWarningText}>
                  This cached text may be stale for the current title or artist.
                </Text>
              </View>
            )}
            <ScrollView style={styles.cachedScroll} contentContainerStyle={styles.cachedContent}>
              <Text selectable style={styles.cachedLyrics}>{cachedEntry.lyricsText}</Text>
            </ScrollView>
          </View>
        ) : (
          <View style={styles.webContainer}>
            {loadError ? (
              <View style={styles.errorOverlay}>
                <Ionicons name="cloud-offline-outline" size={42} color={Colors.textMuted} />
                <Text style={styles.errorTitle}>Page failed to load</Text>
                <Text style={styles.errorText}>{loadError}</Text>
              </View>
            ) : null}
            <WebView
              ref={webViewRef}
              source={{ uri: initialUrl }}
              style={[styles.webView, loadError ? styles.hiddenWebView : null]}
              onNavigationStateChange={handleNavigationChange}
              onMessage={handleMessage}
              onLoadStart={() => {
                setIsLoading(true);
                setLoadError(null);
              }}
              onLoadEnd={() => setIsLoading(false)}
              onError={(event) => {
                setLoadError(event.nativeEvent.description || 'Unable to load page');
                setIsLoading(false);
              }}
              javaScriptEnabled
              domStorageEnabled
              originWhitelist={['https://*', 'http://*']}
              setSupportMultipleWindows={false}
              cacheEnabled
            />
            {isLoading && !loadError && (
              <View style={styles.loadingPill}>
                <ActivityIndicator size="small" color={Colors.textPrimary} />
              </View>
            )}
          </View>
        )}

        {status && (
          <View style={styles.statusPill}>
            <Text style={styles.statusText}>{status}</Text>
          </View>
        )}

        {!cachedTextVisible && !loadError && (
          <View style={styles.fabContainer}>
            <Pressable
              style={[styles.extractButton, isSaving && styles.extractButtonDisabled]}
              onPress={handleExtract}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={Colors.textPrimary} />
              ) : (
                <Ionicons name="copy-outline" size={20} color={Colors.textPrimary} />
              )}
              <Text style={styles.extractButtonText}>
                {isSaving ? 'Saving...' : 'Copy lyrics'}
              </Text>
            </Pressable>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: Colors.card,
    gap: 8,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  headerTitleContainer: {
    flex: 1,
  },
  headerTitle: {
    color: Colors.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  webContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  webView: {
    flex: 1,
  },
  hiddenWebView: {
    height: 0,
  },
  cacheBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,149,0,0.12)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,149,0,0.22)',
  },
  cacheBannerText: {
    flex: 1,
  },
  cacheBannerTitle: {
    color: Colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  cacheBannerSubtitle: {
    color: Colors.warning,
    fontSize: 11,
    marginTop: 2,
  },
  cacheButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: Colors.warning,
  },
  cacheButtonText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '800',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Colors.cardHover,
  },
  offlineText: {
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 12,
  },
  offlineButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: Colors.primary,
  },
  offlineButtonText: {
    color: Colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  errorTitle: {
    color: Colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  errorText: {
    color: Colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  loadingPill: {
    position: 'absolute',
    top: 18,
    alignSelf: 'center',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: Colors.overlay,
  },
  cachedPanel: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  cachedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: Colors.primary,
  },
  badgeText: {
    color: Colors.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  cachedClose: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  cachedCloseText: {
    color: Colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  staleWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,149,0,0.12)',
  },
  staleWarningText: {
    flex: 1,
    color: Colors.warning,
    fontSize: 12,
  },
  cachedScroll: {
    flex: 1,
  },
  cachedContent: {
    padding: 18,
    paddingBottom: 120,
  },
  cachedLyrics: {
    color: Colors.textPrimary,
    fontSize: 16,
    lineHeight: 24,
  },
  statusPill: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 92,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Colors.cardHover,
  },
  statusText: {
    color: Colors.textPrimary,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
  },
  fabContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 26,
  },
  extractButton: {
    minHeight: 54,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: Colors.primary,
  },
  extractButtonDisabled: {
    opacity: 0.7,
  },
  extractButtonText: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
});

export default LyricsWebViewScreen;
