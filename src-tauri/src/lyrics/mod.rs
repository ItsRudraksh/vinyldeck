use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use flate2::read::ZlibDecoder;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tokio::sync::{Mutex, Semaphore};

const LYRICSPLUS_MIRRORS: &[&str] = &[
    "https://lyricsplus.binimum.org",
    "https://lyricsplus.atomix.one",
    "https://lyricsplus.prjktla.workers.dev",
];
const BETTERLYRICS_ENDPOINT: &str = "https://lyrics-api.boidu.dev/getLyrics";
const KUGOU_SEARCH_ENDPOINT: &str = "https://songsearch.kugou.com/song_search_v2";
const KUGOU_CANDIDATES_ENDPOINT: &str = "https://lyrics.kugou.com/search";
const KUGOU_DOWNLOAD_ENDPOINT: &str = "https://lyrics.kugou.com/download";
const KUGOU_XOR_KEY: [u8; 16] = [
    0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e,
    0x69,
];
const LRCLIB_GET_ENDPOINT: &str = "https://lrclib.net/api/get";
const LRCLIB_SEARCH_ENDPOINT: &str = "https://lrclib.net/api/search";
const GTX_TRANSLATE_ENDPOINT: &str = "https://translate.googleapis.com/translate_a/single";
const CLIENTS5_TRANSLATE_ENDPOINT: &str = "https://clients5.google.com/translate_a/t";

const CACHE_FILE_NAME: &str = "lyrics_cache_v1.json";
const CACHE_SCHEMA_VERSION: u32 = 1;
const MAX_DISK_CACHE_ENTRIES: usize = 250;
const MAX_NEGATIVE_CACHE_ENTRIES: usize = 64;
const MAX_CONCURRENT_ENRICH: usize = 5;
const STANZA_BATCH_SIZE: usize = 5;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsQuery {
    pub track: String,
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub duration: u32,
    #[serde(default)]
    pub bypass_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RawLyricsResponse {
    pub provider: String,
    pub format: String,
    pub payload: String,
    pub plain_lyrics: Option<String>,
    pub instrumental: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsEnrichQuery {
    pub track_key: String,
    pub lines: Vec<String>,
    pub target_lang: String,
    #[serde(default)]
    pub ai_api_key: Option<String>,
    #[serde(default)]
    pub ai_provider: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricsEnrichResponse {
    pub source_lang: String,
    pub romanized_lines: Vec<String>,
    pub translated_lines: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedTrackEntry {
    last_accessed_ms: u64,
    response: RawLyricsResponse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedEnrichEntry {
    last_accessed_ms: u64,
    response: LyricsEnrichResponse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedLyricsCache {
    version: u32,
    #[serde(default)]
    tracks: HashMap<String, CachedTrackEntry>,
    #[serde(default)]
    enrichments: HashMap<String, CachedEnrichEntry>,
}

impl Default for PersistedLyricsCache {
    fn default() -> Self {
        Self {
            version: CACHE_SCHEMA_VERSION,
            tracks: HashMap::new(),
            enrichments: HashMap::new(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibRecord {
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
    #[serde(default)]
    instrumental: bool,
    duration: Option<f64>,
}

pub struct LyricsState {
    client: Client,
    cache_path: Mutex<Option<PathBuf>>,
    tracks: Mutex<HashMap<String, CachedTrackEntry>>,
    enrichments: Mutex<HashMap<String, CachedEnrichEntry>>,
    /// Session-only negative cache (never persisted to disk so offline misses recover on restart).
    negative_cache: Mutex<HashMap<String, u64>>,
    disk_write_lock: Arc<Mutex<()>>,
}

impl LyricsState {
    pub fn new() -> Self {
        let client = Client::builder()
            .user_agent("VinylDeck/2.4.0 (https://github.com/ItsRudraksh/vinyldeck)")
            .timeout(Duration::from_secs(8))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            cache_path: Mutex::new(None),
            tracks: Mutex::new(HashMap::new()),
            enrichments: Mutex::new(HashMap::new()),
            negative_cache: Mutex::new(HashMap::new()),
            disk_write_lock: Arc::new(Mutex::new(())),
        }
    }
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn evict_lru_tracks(map: &mut HashMap<String, CachedTrackEntry>, max_entries: usize) {
    while map.len() > max_entries {
        let oldest_key = map
            .iter()
            .min_by_key(|(_, entry)| entry.last_accessed_ms)
            .map(|(k, _)| k.clone());
        match oldest_key {
            Some(k) => {
                map.remove(&k);
            }
            None => break,
        }
    }
}

fn evict_lru_enrichments(map: &mut HashMap<String, CachedEnrichEntry>, max_entries: usize) {
    while map.len() > max_entries {
        let oldest_key = map
            .iter()
            .min_by_key(|(_, entry)| entry.last_accessed_ms)
            .map(|(k, _)| k.clone());
        match oldest_key {
            Some(k) => {
                map.remove(&k);
            }
            None => break,
        }
    }
}

fn write_cache_atomic(path: &PathBuf, payload: &PersistedLyricsCache) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp_path = path.with_extension("json.tmp");
    let serialized = serde_json::to_vec(payload)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    std::fs::write(&tmp_path, serialized)?;
    std::fs::rename(&tmp_path, path)?;
    Ok(())
}

/// Loads persisted LRU lyrics + enrichment cache from Tauri's app-data directory.
/// Non-fatal on missing or corrupt files so startup never fails.
pub async fn initialize_lyrics_cache(app: AppHandle) {
    let Some(state) = app.try_state::<LyricsState>() else {
        return;
    };

    let Ok(app_dir) = app.path().app_data_dir() else {
        return;
    };
    let path = app_dir.join(CACHE_FILE_NAME);

    {
        let mut path_guard = state.cache_path.lock().await;
        *path_guard = Some(path.clone());
    }

    let read_path = path.clone();
    let loaded = tokio::task::spawn_blocking(move || -> Option<PersistedLyricsCache> {
        let bytes = std::fs::read(&read_path).ok()?;
        let parsed: PersistedLyricsCache = serde_json::from_slice(&bytes).ok()?;
        if parsed.version != CACHE_SCHEMA_VERSION {
            return None;
        }
        Some(parsed)
    })
    .await
    .ok()
    .flatten();

    if let Some(mut cache) = loaded {
        evict_lru_tracks(&mut cache.tracks, MAX_DISK_CACHE_ENTRIES);
        evict_lru_enrichments(&mut cache.enrichments, MAX_DISK_CACHE_ENTRIES);

        let mut tracks_guard = state.tracks.lock().await;
        *tracks_guard = cache.tracks;
        let mut enrich_guard = state.enrichments.lock().await;
        *enrich_guard = cache.enrichments;
    }
}

async fn schedule_disk_persist(state: &LyricsState) {
    let path_opt = state.cache_path.lock().await.clone();
    let Some(path) = path_opt else {
        return;
    };

    let write_guard = Arc::clone(&state.disk_write_lock).lock_owned().await;
    let tracks = state.tracks.lock().await.clone();
    let enrichments = state.enrichments.lock().await.clone();
    if tracks.is_empty() && enrichments.is_empty() {
        return;
    }

    let snapshot = PersistedLyricsCache {
        version: CACHE_SCHEMA_VERSION,
        tracks,
        enrichments,
    };

    tokio::task::spawn_blocking(move || {
        let _write_guard = write_guard;
        if let Err(error) = write_cache_atomic(&path, &snapshot) {
            eprintln!("[VinylDeck lyrics] failed to persist on-disk cache: {error}");
        }
    });
}

fn cache_key(query: &LyricsQuery) -> String {
    let bucket = if query.duration > 0 {
        (query.duration / 2) * 2
    } else {
        0
    };
    format!(
        "{}::{}::{}",
        query.artist.trim().to_lowercase(),
        query.track.trim().to_lowercase(),
        bucket
    )
}

#[tauri::command]
pub async fn cmd_lyrics_fetch(
    state: State<'_, LyricsState>,
    query: LyricsQuery,
) -> Result<Option<RawLyricsResponse>, String> {
    if query.track.trim().is_empty() {
        return Ok(None);
    }

    let key = cache_key(&query);
    if !query.bypass_cache {
        {
            let mut tracks = state.tracks.lock().await;
            if let Some(entry) = tracks.get_mut(&key) {
                entry.last_accessed_ms = now_unix_ms();
                return Ok(Some(entry.response.clone()));
            }
        }
        {
            let neg = state.negative_cache.lock().await;
            if neg.contains_key(&key) {
                return Ok(None);
            }
        }
    }

    let resolved = resolve_cascade(&state.client, &query).await;
    let now = now_unix_ms();

    match resolved {
        Some(ref hit) => {
            {
                let mut neg = state.negative_cache.lock().await;
                neg.remove(&key);
            }
            {
                let mut tracks = state.tracks.lock().await;
                tracks.insert(
                    key,
                    CachedTrackEntry {
                        last_accessed_ms: now,
                        response: hit.clone(),
                    },
                );
                evict_lru_tracks(&mut tracks, MAX_DISK_CACHE_ENTRIES);
            }
            schedule_disk_persist(&state).await;
        }
        None => {
            let mut neg = state.negative_cache.lock().await;
            if neg.len() >= MAX_NEGATIVE_CACHE_ENTRIES {
                if let Some(oldest) = neg
                    .iter()
                    .min_by_key(|(_, ts)| **ts)
                    .map(|(k, _)| k.clone())
                {
                    neg.remove(&oldest);
                }
            }
            neg.insert(key, now);
        }
    }

    Ok(resolved)
}

#[tauri::command]
pub async fn cmd_lyrics_enrich(
    state: State<'_, LyricsState>,
    query: LyricsEnrichQuery,
) -> Result<Option<LyricsEnrichResponse>, String> {
    if query.lines.is_empty() {
        return Ok(None);
    }

    let target_lang = query
        .target_lang
        .trim()
        .to_lowercase()
        .split(['-', '_'])
        .next()
        .unwrap_or("en")
        .to_string();

    let ai_key = query
        .ai_api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let ai_provider = query
        .ai_provider
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("gemini");

    let mode_tag = if ai_key.is_some() {
        format!("v3-ai-{ai_provider}")
    } else {
        "v3-gtx".to_string()
    };

    let key = format!(
        "{mode_tag}::{}::{}",
        query.track_key.trim().to_lowercase(),
        target_lang
    );

    {
        let mut enrichments = state.enrichments.lock().await;
        if let Some(entry) = enrichments.get_mut(&key) {
            entry.last_accessed_ms = now_unix_ms();
            return Ok(Some(entry.response.clone()));
        }
    }

    let mut enriched = None;
    if let Some(api_key) = ai_key {
        enriched = fetch_ai_idiomatic_translation(
            &state.client,
            &query.lines,
            &target_lang,
            api_key,
            ai_provider,
        )
        .await;
    }

    if enriched.is_none() {
        enriched =
            fetch_gtx_enrichment_stanza_batched(&state.client, &query.lines, &target_lang).await;
    }

    if let Some(ref response) = enriched {
        {
            let mut enrichments = state.enrichments.lock().await;
            enrichments.insert(
                key,
                CachedEnrichEntry {
                    last_accessed_ms: now_unix_ms(),
                    response: response.clone(),
                },
            );
            evict_lru_enrichments(&mut enrichments, MAX_DISK_CACHE_ENTRIES);
        }
        schedule_disk_persist(&state).await;
    }

    Ok(enriched)
}

async fn clear_lyrics_cache(state: &LyricsState) -> Result<(), String> {
    let write_guard = Arc::clone(&state.disk_write_lock).lock_owned().await;

    state.tracks.lock().await.clear();
    state.enrichments.lock().await.clear();
    state.negative_cache.lock().await.clear();

    if let Some(path) = state.cache_path.lock().await.clone() {
        tokio::task::spawn_blocking(move || {
            let _write_guard = write_guard;
            match std::fs::remove_file(&path) {
                Ok(()) => Ok(()),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(error) => Err(format!("failed to remove lyrics cache: {error}")),
            }
        })
        .await
        .map_err(|error| format!("lyrics cache clear task failed: {error}"))??;
    }

    Ok(())
}

#[tauri::command]
pub async fn cmd_lyrics_clear_cache(state: State<'_, LyricsState>) -> Result<(), String> {
    clear_lyrics_cache(&state).await
}

// ── AI Poetic Translation (Optional BYOK Gemini / OpenAI) ──

#[derive(Debug, Deserialize)]
struct AiLyricsJson {
    #[serde(default)]
    source_lang: String,
    #[serde(default)]
    translated: Vec<String>,
    #[serde(default)]
    romanized: Vec<String>,
}

async fn fetch_ai_idiomatic_translation(
    client: &Client,
    lines: &[String],
    target_lang: &str,
    api_key: &str,
    provider: &str,
) -> Option<LyricsEnrichResponse> {
    let non_empty: Vec<(usize, String)> = lines
        .iter()
        .enumerate()
        .filter_map(|(i, s)| {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some((i, trimmed.to_string()))
            }
        })
        .collect();

    if non_empty.is_empty() {
        return None;
    }

    let numbered_input: Vec<String> = non_empty
        .iter()
        .enumerate()
        .map(|(seq, (_, text))| format!("{seq}: {text}"))
        .collect();
    let expected_len = non_empty.len();

    let system_prompt = format!(
        "You are an expert literary song-lyric translator. Translate every numbered lyric line into natural, idiomatic {target_lang} preserving poetic meaning, slang, idioms, and emotional tone (never translate idioms literally). Also provide natural phonetic romanization for non-Latin lines (empty string if already Latin). Return strict JSON with keys: \"source_lang\" (ISO 639-1 code), \"translated\" (array of EXACTLY {expected_len} strings matching the input order), and \"romanized\" (array of EXACTLY {expected_len} strings)."
    );
    let user_prompt = numbered_input.join("\n");

    let raw_json_text = if provider.eq_ignore_ascii_case("openai") {
        let body = json!({
            "model": "gpt-4o-mini",
            "temperature": 0.25,
            "response_format": { "type": "json_object" },
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_prompt }
            ]
        });

        let resp = client
            .post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(api_key)
            .json(&body)
            .timeout(Duration::from_secs(16))
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }
        let val: Value = resp.json().await.ok()?;
        val.pointer("/choices/0/message/content")
            .and_then(Value::as_str)?
            .to_string()
    } else {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
        );
        let body = json!({
            "systemInstruction": {
                "parts": [{ "text": system_prompt }]
            },
            "contents": [{
                "role": "user",
                "parts": [{ "text": user_prompt }]
            }],
            "generationConfig": {
                "temperature": 0.25,
                "responseMimeType": "application/json",
                "thinkingConfig": { "thinkingBudget": 0 },
                "responseSchema": {
                    "type": "OBJECT",
                    "properties": {
                        "source_lang": { "type": "STRING" },
                        "translated": {
                            "type": "ARRAY",
                            "items": { "type": "STRING" }
                        },
                        "romanized": {
                            "type": "ARRAY",
                            "items": { "type": "STRING" }
                        }
                    },
                    "required": ["source_lang", "translated"]
                }
            }
        });

        let resp = client
            .post(&url)
            .json(&body)
            .timeout(Duration::from_secs(16))
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }
        let val: Value = resp.json().await.ok()?;
        val.pointer("/candidates/0/content/parts/0/text")
            .and_then(Value::as_str)?
            .to_string()
    };

    let parsed: AiLyricsJson = serde_json::from_str(raw_json_text.trim()).ok()?;
    if parsed.translated.len() != expected_len {
        return None;
    }

    let mut all_translated = vec![String::new(); lines.len()];
    let mut all_romanized = vec![String::new(); lines.len()];

    for (seq, (orig_idx, _)) in non_empty.iter().enumerate() {
        if let Some(tr) = parsed.translated.get(seq) {
            all_translated[*orig_idx] = tr.trim().to_string();
        }
        if let Some(rm) = parsed.romanized.get(seq) {
            all_romanized[*orig_idx] = rm.trim().to_string();
        }
    }

    let source_lang = parsed
        .source_lang
        .trim()
        .to_lowercase()
        .split(['-', '_'])
        .next()
        .unwrap_or("")
        .to_string();

    Some(LyricsEnrichResponse {
        source_lang,
        romanized_lines: all_romanized,
        translated_lines: all_translated,
    })
}

// ── Stanza-Batched Context-Aware Zero-Key Translation (GTX POST + clients5 fallback) ──

fn parse_gtx_single_line(value: &Value) -> Option<(String, String, String)> {
    let segments = value.get(0)?.as_array()?;
    let mut translated_joined = String::new();
    let mut romanized_parts: Vec<String> = Vec::new();

    for seg in segments {
        let Some(tuple) = seg.as_array() else {
            continue;
        };
        if let Some(tr) = tuple.first().and_then(Value::as_str) {
            translated_joined.push_str(tr);
        }
        if let Some(rm) = tuple.get(3).and_then(Value::as_str) {
            let trimmed = rm.trim();
            if !trimmed.is_empty() {
                romanized_parts.push(trimmed.to_string());
            }
        }
    }

    let source_lang = value
        .get(2)
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_lowercase()
        .split(['-', '_'])
        .next()
        .unwrap_or("")
        .to_string();

    let translated = translated_joined
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let romanized = romanized_parts
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    Some((source_lang, romanized, translated))
}

fn parse_gtx_stanza_response(
    value: &Value,
    expected_lines: usize,
    input_char_count: usize,
) -> Option<(String, Vec<String>, Vec<String>)> {
    let segments = value.get(0)?.as_array()?;
    let mut translated_joined = String::new();
    let mut romanized_joined = String::new();

    for seg in segments {
        let Some(tuple) = seg.as_array() else {
            continue;
        };
        if let Some(tr) = tuple.first().and_then(Value::as_str) {
            translated_joined.push_str(tr);
        }
        if let Some(rm) = tuple.get(3).and_then(Value::as_str) {
            romanized_joined.push_str(rm);
        }
    }

    let tr_lines: Vec<String> = translated_joined
        .split('\n')
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();

    if tr_lines.len() != expected_lines {
        return None;
    }

    let total_tr_chars: usize = tr_lines.iter().map(|s| s.chars().count()).sum();
    if input_char_count >= 12 && total_tr_chars * 10 < input_char_count * 3 {
        return None;
    }

    let rm_raw: Vec<String> = romanized_joined
        .split('\n')
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();
    let rm_lines = if rm_raw.len() == expected_lines {
        rm_raw
    } else {
        vec![String::new(); expected_lines]
    };

    let source_lang = value
        .get(2)
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_lowercase()
        .split(['-', '_'])
        .next()
        .unwrap_or("")
        .to_string();

    Some((source_lang, rm_lines, tr_lines))
}

async fn fetch_stanza_gtx_post(
    client: &Client,
    stanza_lines: &[&str],
    target_lang: &str,
) -> Option<(String, Vec<String>, Vec<String>)> {
    let joined = stanza_lines.join("\n");
    let input_chars = joined.chars().count();

    // Primary: Google GTX POST with stanza context
    if let Ok(resp) = client
        .post(GTX_TRANSLATE_ENDPOINT)
        .query(&[
            ("client", "gtx"),
            ("sl", "auto"),
            ("tl", target_lang),
            ("dt", "t"),
            ("dt", "rm"),
        ])
        .form(&[("q", joined.as_str())])
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(parsed) =
                    parse_gtx_stanza_response(&json, stanza_lines.len(), input_chars)
                {
                    return Some(parsed);
                }
            }
        }
    }

    // Secondary: Chrome dictionary extension POST endpoint
    if let Ok(resp) = client
        .post(CLIENTS5_TRANSLATE_ENDPOINT)
        .query(&[
            ("client", "dict-chrome-ex"),
            ("sl", "auto"),
            ("tl", target_lang),
        ])
        .form(&[("q", joined.as_str())])
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                // clients5 returns either [["translated", "src"]] or ["translated"]
                let extracted = json
                    .as_array()
                    .and_then(|arr| arr.first())
                    .and_then(|first| {
                        if let Some(s) = first.as_str() {
                            Some((String::new(), s.to_string()))
                        } else if let Some(inner) = first.as_array() {
                            let tr = inner.first()?.as_str()?.to_string();
                            let src = inner
                                .get(1)
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_lowercase();
                            Some((src, tr))
                        } else {
                            None
                        }
                    });

                if let Some((src, tr_joined)) = extracted {
                    let tr_lines: Vec<String> = tr_joined
                        .split('\n')
                        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
                        .collect();
                    if tr_lines.len() == stanza_lines.len() {
                        let total_tr_chars: usize =
                            tr_lines.iter().map(|s| s.chars().count()).sum();
                        if input_chars < 12 || total_tr_chars * 10 >= input_chars * 3 {
                            return Some((src, vec![String::new(); stanza_lines.len()], tr_lines));
                        }
                    }
                }
            }
        }
    }

    None
}

async fn fetch_single_line_gtx(
    client: &Client,
    line: &str,
    target_lang: &str,
) -> Option<(String, String, String)> {
    let params = [
        ("client", "gtx"),
        ("sl", "auto"),
        ("tl", target_lang),
        ("dt", "t"),
        ("dt", "rm"),
        ("q", line),
    ];

    let resp = client
        .get(GTX_TRANSLATE_ENDPOINT)
        .query(&params)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let json: Value = resp.json().await.ok()?;
    parse_gtx_single_line(&json)
}

/// Context-aware stanza-batched translation (groups of 5 lines via POST) with strict
/// 1:1 line-count & truncation guards. Falls back to per-line GTX only for any stanza
/// that fails or drifts in line count.
async fn fetch_gtx_enrichment_stanza_batched(
    client: &Client,
    lines: &[String],
    target_lang: &str,
) -> Option<LyricsEnrichResponse> {
    let non_empty: Vec<(usize, String)> = lines
        .iter()
        .enumerate()
        .filter_map(|(idx, raw)| {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some((idx, trimmed.to_string()))
            }
        })
        .collect();

    if non_empty.is_empty() {
        return None;
    }

    let chunks: Vec<Vec<(usize, String)>> = non_empty
        .chunks(STANZA_BATCH_SIZE)
        .map(|slice| slice.to_vec())
        .collect();

    let semaphore = Arc::new(Semaphore::new(MAX_CONCURRENT_ENRICH));
    let mut handles = Vec::with_capacity(chunks.len());

    for chunk in chunks {
        let client_clone = client.clone();
        let lang_clone = target_lang.to_string();
        let sem_clone = Arc::clone(&semaphore);

        handles.push(tokio::spawn(async move {
            let _permit = sem_clone.acquire_owned().await.ok()?;
            let stanza_hit = {
                let refs: Vec<&str> = chunk.iter().map(|(_, s)| s.as_str()).collect();
                fetch_stanza_gtx_post(&client_clone, &refs, &lang_clone).await
            };

            if let Some((src, rms, trs)) = stanza_hit {
                let mut rows = Vec::with_capacity(chunk.len());
                for (i, (orig_idx, _)) in chunk.iter().enumerate() {
                    rows.push((
                        *orig_idx,
                        src.clone(),
                        rms.get(i).cloned().unwrap_or_default(),
                        trs.get(i).cloned().unwrap_or_default(),
                    ));
                }
                return Some(rows);
            }

            // Fallback per-line only for this stanza
            let mut rows = Vec::with_capacity(chunk.len());
            for (orig_idx, text) in chunk {
                if let Some((src, rm, tr)) =
                    fetch_single_line_gtx(&client_clone, &text, &lang_clone).await
                {
                    rows.push((orig_idx, src, rm, tr));
                }
            }
            if rows.is_empty() {
                None
            } else {
                Some(rows)
            }
        }));
    }

    let mut all_romanized = vec![String::new(); lines.len()];
    let mut all_translated = vec![String::new(); lines.len()];
    let mut lang_counts: HashMap<String, usize> = HashMap::new();
    let mut any_success = false;

    for handle in handles {
        if let Ok(Some(rows)) = handle.await {
            for (idx, src, rm, tr) in rows {
                any_success = true;
                if !src.is_empty() {
                    *lang_counts.entry(src).or_insert(0) += 1;
                }
                all_romanized[idx] = rm;
                all_translated[idx] = tr;
            }
        }
    }

    if !any_success {
        return None;
    }

    let detected_lang = lang_counts
        .into_iter()
        .max_by_key(|(_, count)| *count)
        .map(|(lang, _)| lang)
        .unwrap_or_default();

    Some(LyricsEnrichResponse {
        source_lang: detected_lang,
        romanized_lines: all_romanized,
        translated_lines: all_translated,
    })
}

// ── Multi-Tier Synced Lyrics Cascade ──

fn clean_search_title(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    for marker in [
        "(Official Video)",
        "(Official Music Video)",
        "(Official Audio)",
        "(Lyric Video)",
        "[Official Video]",
        "[Official Audio]",
        "[Lyric Video]",
        "(Official)",
    ] {
        let lower_s = s.to_ascii_lowercase();
        let lower_m = marker.to_ascii_lowercase();
        if let Some(pos) = lower_s.find(&lower_m) {
            if s.is_char_boundary(pos) && s.is_char_boundary(pos + marker.len()) {
                s.replace_range(pos..pos + marker.len(), "");
            }
        }
    }
    let lower_s = s.to_ascii_lowercase();
    if let Some(pos) = lower_s.find(" feat.").or_else(|| lower_s.find(" ft.")) {
        if s.is_char_boundary(pos) {
            s.truncate(pos);
        }
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn decode_krc_bytes(raw: &[u8]) -> Option<String> {
    if raw.len() <= 4 || &raw[..4] != b"krc1" {
        return None;
    }
    let xored: Vec<u8> = raw[4..]
        .iter()
        .enumerate()
        .map(|(i, b)| b ^ KUGOU_XOR_KEY[i % KUGOU_XOR_KEY.len()])
        .collect();

    let mut decoder = ZlibDecoder::new(&xored[..]);
    let mut decoded = String::new();
    decoder.read_to_string(&mut decoded).ok()?;
    let trimmed = decoded.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

async fn fetch_kugou_krc(client: &Client, query: &LyricsQuery) -> Option<RawLyricsResponse> {
    let clean_title = clean_search_title(&query.track);
    let clean_artist = query.artist.trim();
    let keyword = format!("{clean_title} {clean_artist}").trim().to_string();
    if keyword.is_empty() {
        return None;
    }

    // Step 1: Search KuGou catalog for song FileHash + Duration
    let search_resp = client
        .get(KUGOU_SEARCH_ENDPOINT)
        .query(&[
            ("keyword", keyword.as_str()),
            ("page", "1"),
            ("pagesize", "8"),
        ])
        .timeout(Duration::from_millis(3500))
        .send()
        .await
        .ok()?;
    if !search_resp.status().is_success() {
        return None;
    }

    let search_json: Value = search_resp.json().await.ok()?;
    let lists = search_json.pointer("/data/lists")?.as_array()?;
    if lists.is_empty() {
        return None;
    }

    let target_sec = query.duration as i64;
    let best_song = lists
        .iter()
        .filter_map(|item| {
            let hash = item.get("FileHash").and_then(Value::as_str)?;
            if hash.trim().is_empty() {
                return None;
            }
            let dur = item.get("Duration").and_then(Value::as_i64).unwrap_or(0);
            let diff = if target_sec > 0 && dur > 0 {
                (dur - target_sec).abs()
            } else {
                0
            };
            Some((hash.to_string(), dur, diff))
        })
        .min_by_key(|(_, _, diff)| *diff)?;

    if target_sec > 0 && best_song.1 > 0 && best_song.2 > 14 {
        return None;
    }

    let dur_ms = if best_song.1 > 0 {
        best_song.1 * 1000
    } else if query.duration > 0 {
        (query.duration as i64) * 1000
    } else {
        0
    };
    let dur_ms_str = dur_ms.to_string();

    // Step 2: Fetch KRC lyric candidates
    let cand_resp = client
        .get(KUGOU_CANDIDATES_ENDPOINT)
        .query(&[
            ("ver", "1"),
            ("man", "yes"),
            ("client", "mobi"),
            ("keyword", clean_title.as_str()),
            ("duration", dur_ms_str.as_str()),
            ("hash", best_song.0.as_str()),
        ])
        .timeout(Duration::from_millis(3500))
        .send()
        .await
        .ok()?;
    if !cand_resp.status().is_success() {
        return None;
    }

    let cand_json: Value = cand_resp.json().await.ok()?;
    let candidates = cand_json.get("candidates")?.as_array()?;
    let first_cand = candidates.iter().find_map(|c| {
        let id = c.get("id").and_then(Value::as_str)?;
        let accesskey = c.get("accesskey").and_then(Value::as_str)?;
        if id.is_empty() || accesskey.is_empty() {
            return None;
        }
        Some((id.to_string(), accesskey.to_string()))
    })?;

    // Step 3: Download base64-encoded XOR+zlib KRC payload
    let dl_resp = client
        .get(KUGOU_DOWNLOAD_ENDPOINT)
        .query(&[
            ("ver", "1"),
            ("id", first_cand.0.as_str()),
            ("accesskey", first_cand.1.as_str()),
            ("fmt", "krc"),
            ("charset", "utf8"),
        ])
        .timeout(Duration::from_millis(3500))
        .send()
        .await
        .ok()?;
    if !dl_resp.status().is_success() {
        return None;
    }

    let dl_json: Value = dl_resp.json().await.ok()?;
    let b64_content = dl_json.get("content").and_then(Value::as_str)?;
    let raw_bytes = BASE64_STANDARD.decode(b64_content.trim()).ok()?;
    let decoded = decode_krc_bytes(&raw_bytes)?;

    if !decoded.contains('<') || !decoded.contains('>') {
        return None;
    }

    Some(RawLyricsResponse {
        provider: "kugou".to_string(),
        format: "krc".to_string(),
        payload: decoded,
        plain_lyrics: None,
        instrumental: false,
    })
}

async fn resolve_cascade(client: &Client, query: &LyricsQuery) -> Option<RawLyricsResponse> {
    // Tier 1: LyricsPlus (word/syllable karaoke timings)
    let tier1 = fetch_lyricsplus(client, query).await;
    if let Some(ref hit) = tier1 {
        if hit.payload.contains("\"syllabus\"") || hit.payload.contains("\"Word\"") {
            return tier1;
        }
    }

    // Tier 2: BetterLyrics TTML (word/syllable timings)
    let tier2 = fetch_betterlyrics(client, query).await;
    if let Some(ref hit) = tier2 {
        if hit.payload.contains("<span") {
            return tier2;
        }
    }

    // Tier 3: KuGou KRC (direct anonymous word/character-level karaoke timings)
    if let Some(hit) = fetch_kugou_krc(client, query).await {
        return Some(hit);
    }

    // Tier 4: LRCLIB (line-synced LRC, plain lyrics, or instrumental)
    if let Some(hit) = fetch_lrclib(client, query).await {
        if hit.format == "plain" {
            if let Some(timed_fallback) = tier1.or(tier2) {
                return Some(timed_fallback);
            }
        }
        return Some(hit);
    }

    tier1.or(tier2)
}

async fn fetch_lyricsplus(client: &Client, query: &LyricsQuery) -> Option<RawLyricsResponse> {
    let mut params: Vec<(&str, String)> = vec![
        ("title", query.track.clone()),
        ("artist", query.artist.clone()),
        ("source", "apple,musixmatch,spotify".to_string()),
    ];
    if !query.album.is_empty() {
        params.push(("album", query.album.clone()));
    }
    if query.duration > 0 {
        params.push(("duration", query.duration.to_string()));
    }

    for mirror in LYRICSPLUS_MIRRORS {
        let url = format!("{mirror}/v2/lyrics/get");
        let Ok(resp) = client
            .get(&url)
            .query(&params)
            .timeout(Duration::from_millis(3500))
            .send()
            .await
        else {
            continue;
        };

        if !resp.status().is_success() {
            continue;
        }

        let Ok(body) = resp.text().await else {
            continue;
        };
        if body.contains("\"lyrics\"") && body.len() > 24 {
            return Some(RawLyricsResponse {
                provider: "lyricsplus".to_string(),
                format: "lyricsplus_json".to_string(),
                payload: body,
                plain_lyrics: None,
                instrumental: false,
            });
        }
    }

    None
}

async fn fetch_betterlyrics(client: &Client, query: &LyricsQuery) -> Option<RawLyricsResponse> {
    let mut params: Vec<(&str, String)> =
        vec![("s", query.track.clone()), ("a", query.artist.clone())];
    if !query.album.is_empty() {
        params.push(("al", query.album.clone()));
    }
    if query.duration > 0 {
        params.push(("d", query.duration.to_string()));
    }

    let resp = client
        .get(BETTERLYRICS_ENDPOINT)
        .query(&params)
        .timeout(Duration::from_millis(3500))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let body = resp.text().await.ok()?;
    let ttml = if body.trim_start().starts_with('{') {
        let value: serde_json::Value = serde_json::from_str(&body).ok()?;
        value
            .get("ttml")
            .or_else(|| value.get("lyrics"))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string()
    } else {
        body
    };

    if ttml.contains("<p") {
        Some(RawLyricsResponse {
            provider: "betterlyrics".to_string(),
            format: "ttml".to_string(),
            payload: ttml,
            plain_lyrics: None,
            instrumental: false,
        })
    } else {
        None
    }
}

fn map_lrclib_record(record: LrcLibRecord) -> Option<RawLyricsResponse> {
    if record.instrumental {
        return Some(RawLyricsResponse {
            provider: "lrclib".to_string(),
            format: "instrumental".to_string(),
            payload: String::new(),
            plain_lyrics: None,
            instrumental: true,
        });
    }

    if let Some(synced) = record.synced_lyrics.filter(|s| !s.trim().is_empty()) {
        return Some(RawLyricsResponse {
            provider: "lrclib".to_string(),
            format: "lrc".to_string(),
            payload: synced,
            plain_lyrics: record.plain_lyrics,
            instrumental: false,
        });
    }

    if let Some(plain) = record.plain_lyrics.filter(|s| !s.trim().is_empty()) {
        return Some(RawLyricsResponse {
            provider: "lrclib".to_string(),
            format: "plain".to_string(),
            payload: plain.clone(),
            plain_lyrics: Some(plain),
            instrumental: false,
        });
    }

    None
}

async fn search_lrclib_candidates(
    client: &Client,
    track: &str,
    artist: &str,
    target_duration: u32,
) -> Option<RawLyricsResponse> {
    let mut search_params: Vec<(&str, &str)> = vec![("track_name", track)];
    if !artist.trim().is_empty() {
        search_params.push(("artist_name", artist));
    }

    let resp = client
        .get(LRCLIB_SEARCH_ENDPOINT)
        .query(&search_params)
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let mut records = resp.json::<Vec<LrcLibRecord>>().await.ok()?;
    let target = target_duration as f64;
    records.sort_by(|a, b| {
        let a_synced = if a.synced_lyrics.is_some() { 0 } else { 1 };
        let b_synced = if b.synced_lyrics.is_some() { 0 } else { 1 };
        a_synced.cmp(&b_synced).then_with(|| {
            if target_duration > 0 {
                let da = (a.duration.unwrap_or(target) - target).abs();
                let db = (b.duration.unwrap_or(target) - target).abs();
                da.total_cmp(&db)
            } else {
                std::cmp::Ordering::Equal
            }
        })
    });

    for candidate in records {
        if target_duration > 0 {
            if let Some(dur) = candidate.duration {
                if (dur - target).abs() > 14.0 {
                    continue;
                }
            }
        }
        if let Some(mapped) = map_lrclib_record(candidate) {
            return Some(mapped);
        }
    }

    None
}

async fn fetch_lrclib(client: &Client, query: &LyricsQuery) -> Option<RawLyricsResponse> {
    let mut exact_params: Vec<(&str, String)> = vec![
        ("track_name", query.track.clone()),
        ("artist_name", query.artist.clone()),
    ];
    if !query.album.is_empty() {
        exact_params.push(("album_name", query.album.clone()));
    }
    if query.duration > 0 {
        exact_params.push(("duration", query.duration.to_string()));
    }

    if let Ok(resp) = client
        .get(LRCLIB_GET_ENDPOINT)
        .query(&exact_params)
        .timeout(Duration::from_secs(4))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(record) = resp.json::<LrcLibRecord>().await {
                if let Some(mapped) = map_lrclib_record(record) {
                    return Some(mapped);
                }
            }
        }
    }

    // Fallback 1: fuzzy LRCLIB search with exact title + artist
    if let Some(hit) =
        search_lrclib_candidates(client, &query.track, &query.artist, query.duration).await
    {
        return Some(hit);
    }

    // Fallback 2: cleaned title (strip "(Official Video)", "feat.", etc.)
    let cleaned = clean_search_title(&query.track);
    if !cleaned.is_empty() && cleaned != query.track.trim() {
        if let Some(hit) =
            search_lrclib_candidates(client, &cleaned, &query.artist, query.duration).await
        {
            return Some(hit);
        }
    }

    // Fallback 3: mashup split ("Song A X Song B" -> search primary track)
    if let Some((first_half, _)) = cleaned.split_once(" X ").or_else(|| cleaned.split_once(" x ")) {
        let first = first_half.trim();
        if first.len() >= 3 {
            if let Some(hit) = search_lrclib_candidates(client, first, "", 0).await {
                return Some(hit);
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use std::collections::HashMap;

    use super::{
        clear_lyrics_cache, decode_krc_bytes, evict_lru_tracks, parse_gtx_single_line,
        parse_gtx_stanza_response, schedule_disk_persist, CachedTrackEntry, LyricsState,
        PersistedLyricsCache, RawLyricsResponse, CACHE_FILE_NAME, CACHE_SCHEMA_VERSION,
        KUGOU_XOR_KEY,
    };
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    #[test]
    fn parses_gtx_single_line_translation_and_romanization() {
        let payload = json!([
            [
                ["I'd rather die", "死ぬのがいいわ", null, null, 10],
                [null, null, null, "Shinu no ga ii wa"]
            ],
            null,
            "ja"
        ]);

        let (src, rom, tr) = parse_gtx_single_line(&payload).expect("should parse gtx line");
        assert_eq!(src, "ja");
        assert_eq!(tr, "I'd rather die");
        assert_eq!(rom, "Shinu no ga ii wa");
    }

    #[test]
    fn parses_gtx_stanza_batch_and_rejects_line_count_drift() {
        let payload = json!([
            [
                ["Line one\n", "पहली लाइन\n", null, null, 10],
                ["Line two", "दूसरी लाइन", null, null, 10],
                [null, null, null, "Pahli line\nDoosri line"]
            ],
            null,
            "hi"
        ]);

        let (src, rms, trs) =
            parse_gtx_stanza_response(&payload, 2, 20).expect("should parse 2-line stanza");
        assert_eq!(src, "hi");
        assert_eq!(trs, vec!["Line one", "Line two"]);
        assert_eq!(rms, vec!["Pahli line", "Doosri line"]);

        assert!(parse_gtx_stanza_response(&payload, 3, 20).is_none());
    }

    #[test]
    fn decodes_kugou_krc_xor_and_zlib_payload() {
        let sample_krc = "[1000,2000]<0,500,0>Hel<500,500,0>lo";
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(sample_krc.as_bytes()).expect("compress");
        let compressed = encoder.finish().expect("finish zlib");

        let mut raw = Vec::from(&b"krc1"[..]);
        for (i, b) in compressed.iter().enumerate() {
            raw.push(b ^ KUGOU_XOR_KEY[i % KUGOU_XOR_KEY.len()]);
        }

        let decoded = decode_krc_bytes(&raw).expect("decode krc");
        assert_eq!(decoded, sample_krc);
    }

    #[test]
    fn evicts_least_recently_used_track_entries() {
        let mut map = HashMap::new();
        let sample = RawLyricsResponse {
            provider: "lrclib".to_string(),
            format: "lrc".to_string(),
            payload: "[00:01.00]Hello".to_string(),
            plain_lyrics: None,
            instrumental: false,
        };
        map.insert(
            "old".to_string(),
            CachedTrackEntry {
                last_accessed_ms: 100,
                response: sample.clone(),
            },
        );
        map.insert(
            "mid".to_string(),
            CachedTrackEntry {
                last_accessed_ms: 200,
                response: sample.clone(),
            },
        );
        map.insert(
            "new".to_string(),
            CachedTrackEntry {
                last_accessed_ms: 300,
                response: sample,
            },
        );

        evict_lru_tracks(&mut map, 2);
        assert_eq!(map.len(), 2);
        assert!(!map.contains_key("old"));
        assert!(map.contains_key("mid"));
        assert!(map.contains_key("new"));
    }

    #[test]
    fn persisted_cache_roundtrips_json() {
        let mut cache = PersistedLyricsCache::default();
        assert_eq!(cache.version, CACHE_SCHEMA_VERSION);
        cache.tracks.insert(
            "artist::track::180".to_string(),
            CachedTrackEntry {
                last_accessed_ms: 999,
                response: RawLyricsResponse {
                    provider: "betterlyrics".to_string(),
                    format: "ttml".to_string(),
                    payload: "<tt><p begin=\"1s\">Hi</p></tt>".to_string(),
                    plain_lyrics: None,
                    instrumental: false,
                },
            },
        );

        let bytes = serde_json::to_vec(&cache).expect("serialize");
        let decoded: PersistedLyricsCache = serde_json::from_slice(&bytes).expect("deserialize");
        assert_eq!(decoded.version, CACHE_SCHEMA_VERSION);
        assert_eq!(decoded.tracks.len(), 1);
    }

    fn unique_temp_dir(label: &str) -> std::path::PathBuf {
        static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let id = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "vinyldeck_lyrics_test_{label}_{}_{id}",
            std::process::id()
        ));

        std::fs::create_dir(&dir).expect("create temp dir");
        dir
    }

    fn sample_track_entry(last_accessed_ms: u64, payload: &str) -> CachedTrackEntry {
        CachedTrackEntry {
            last_accessed_ms,
            response: RawLyricsResponse {
                provider: "lrclib".to_string(),
                format: "lrc".to_string(),
                payload: payload.to_string(),
                plain_lyrics: None,
                instrumental: false,
            },
        }
    }

    #[tokio::test]
    async fn persist_and_clear_are_serialized_with_temp_file() {
        let temp_dir = unique_temp_dir("persist_clear");
        let cache_path = temp_dir.join(CACHE_FILE_NAME);
        let tmp_path = cache_path.with_extension("json.tmp");

        let state = LyricsState::new();
        *state.cache_path.lock().await = Some(cache_path.clone());

        state
            .tracks
            .lock()
            .await
            .insert("a::t1::180".to_string(), sample_track_entry(1, "[00:01]1"));
        schedule_disk_persist(&state).await;

        state
            .tracks
            .lock()
            .await
            .insert("a::t2::200".to_string(), sample_track_entry(2, "[00:02]2"));
        schedule_disk_persist(&state).await;

        {
            drop(state.disk_write_lock.lock().await);
        }

        let bytes = std::fs::read(&cache_path).expect("read persisted cache");
        let decoded: PersistedLyricsCache =
            serde_json::from_slice(&bytes).expect("decode persisted cache");
        assert_eq!(decoded.version, CACHE_SCHEMA_VERSION);
        assert_eq!(decoded.tracks.len(), 2);
        assert!(!tmp_path.exists());

        state
            .tracks
            .lock()
            .await
            .insert("a::t3::210".to_string(), sample_track_entry(3, "[00:03]3"));
        schedule_disk_persist(&state).await;

        clear_lyrics_cache(&state)
            .await
            .expect("clear after detached persist should succeed");
        assert!(state.tracks.lock().await.is_empty());
        assert!(state.enrichments.lock().await.is_empty());
        assert!(state.negative_cache.lock().await.is_empty());
        assert!(!cache_path.exists());
        assert!(!tmp_path.exists());

        clear_lyrics_cache(&state)
            .await
            .expect("clearing missing cache file should ignore NotFound");

        *state.cache_path.lock().await = Some(temp_dir.clone());
        let err = clear_lyrics_cache(&state)
            .await
            .expect_err("clearing directory path should surface IO error");
        assert!(err.contains("failed to remove lyrics cache"));

        std::fs::remove_dir(&temp_dir).expect("remove empty test directory");
    }
}
