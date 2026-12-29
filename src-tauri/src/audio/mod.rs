// src-tauri/src/audio/mod.rs
// Real-time Windows WASAPI Loopback FFT engine -> Tauri Channel (32 bytes/frame @ 60 Hz).
// Extracts 4 frequency bands (Sub-Bass, Bass, Vocals/Mids, Air/Highs), RMS energy,
// spectral flux, beat onset, and vocal-band onset for kinetic typography snapping.

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State,
};

/// 8 x f32 = 32 bytes per frame sent as raw little-endian bytes over Tauri Channel.
/// [0] sub_bass (20-60 Hz)
/// [1] bass     (60-250 Hz)
/// [2] vocals   (250-2000 Hz)
/// [3] air      (2000-16000 Hz)
/// [4] rms      (overall loudness 0..1)
/// [5] flux     (half-wave rectified spectral flux 0..1)
/// [6] beat_onset  (0 or 1 pulse, 120 ms refractory)
/// [7] vocal_onset (0 or 1 pulse in 250-4000 Hz band, 95 ms refractory)
#[derive(Debug, Default, Clone, Copy)]
pub struct AudioTelemetryFrame {
    pub sub_bass: f32,
    pub bass: f32,
    pub vocals: f32,
    pub air: f32,
    pub rms: f32,
    pub flux: f32,
    pub beat_onset: f32,
    pub vocal_onset: f32,
}

impl AudioTelemetryFrame {
    pub fn to_le_bytes(self) -> Vec<u8> {
        let mut out = Vec::with_capacity(32);
        for v in [
            self.sub_bass,
            self.bass,
            self.vocals,
            self.air,
            self.rms,
            self.flux,
            self.beat_onset,
            self.vocal_onset,
        ] {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out
    }

    pub fn decay(&mut self, factor: f32) {
        self.sub_bass *= factor;
        self.bass *= factor;
        self.vocals *= factor;
        self.air *= factor;
        self.rms *= factor;
        self.flux *= factor;
        self.beat_onset = 0.0;
        self.vocal_onset = 0.0;
    }
}

pub struct AudioState {
    running: Arc<AtomicBool>,
    channel: Arc<Mutex<Option<Channel<InvokeResponseBody>>>>,
}

impl AudioState {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            channel: Arc::new(Mutex::new(None)),
        }
    }
}

#[tauri::command]
pub fn cmd_audio_subscribe(
    state: State<'_, AudioState>,
    on_frame: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    {
        let mut slot = state.channel.lock().unwrap_or_else(|e| e.into_inner());
        *slot = Some(on_frame);
    }

    if !state.running.swap(true, Ordering::SeqCst) {
        let running = Arc::clone(&state.running);
        let channel = Arc::clone(&state.channel);
        std::thread::Builder::new()
            .name("vinyldeck-wasapi-fft".into())
            .spawn(move || run_capture_loop(running, channel))
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

#[tauri::command]
pub fn cmd_audio_unsubscribe(state: State<'_, AudioState>) -> Result<(), String> {
    state.running.store(false, Ordering::SeqCst);
    let mut slot = state.channel.lock().unwrap_or_else(|e| e.into_inner());
    *slot = None;
    Ok(())
}

#[cfg(windows)]
fn run_capture_loop(
    running: Arc<AtomicBool>,
    channel: Arc<Mutex<Option<Channel<InvokeResponseBody>>>>,
) {
    use realfft::RealFftPlanner;
    use std::collections::VecDeque;
    use std::time::{Duration, Instant};
    use wasapi::{
        get_default_device, initialize_mta, Direction, SampleType, ShareMode, WaveFormat,
    };

    let _ = initialize_mta();

    const FFT_SIZE: usize = 2048;
    const HOP_MS: u64 = 16; // ~60 Hz UI cadence
    let mut planner = RealFftPlanner::<f32>::new();
    let r2c = planner.plan_fft_forward(FFT_SIZE);
    let mut scratch = r2c.make_scratch_vec();
    let mut spectrum = r2c.make_output_vec();
    let mut prev_mags = vec![0.0f32; spectrum.len()];
    let mut input_buf = vec![0.0f32; FFT_SIZE];

    // Precompute Hann window
    let hann: Vec<f32> = (0..FFT_SIZE)
        .map(|i| {
            let phase = 2.0 * std::f32::consts::PI * (i as f32) / ((FFT_SIZE - 1) as f32);
            0.5 * (1.0 - phase.cos())
        })
        .collect();

    let mut smoothed = AudioTelemetryFrame::default();
    let mut last_beat_at = Instant::now() - Duration::from_secs(1);
    let mut last_vocal_at = Instant::now() - Duration::from_secs(1);
    let mut flux_avg = 0.05f32;
    let mut vocal_flux_avg = 0.04f32;

    while running.load(Ordering::Relaxed) {
        let device = match get_default_device(&Direction::Render) {
            Ok(d) => d,
            Err(_) => {
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
        };

        let mut audio_client = match device.get_iaudioclient() {
            Ok(c) => c,
            Err(_) => {
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
        };

        let mix_format = match audio_client.get_mixformat() {
            Ok(fmt) => fmt,
            Err(_) => {
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
        };

        let sample_rate = mix_format.get_samplespersec() as f32;
        let channels = mix_format.get_nchannels().max(1) as usize;
        let desired = WaveFormat::new(
            32,
            32,
            &SampleType::Float,
            sample_rate as usize,
            channels,
            None,
        );

        let (_, min_time) = audio_client.get_periods().unwrap_or((100_000, 100_000));
        if audio_client
            .initialize_client(
                &desired,
                min_time,
                &Direction::Capture,
                &ShareMode::Shared,
                true, // loopback = true
            )
            .is_err()
        {
            std::thread::sleep(Duration::from_millis(500));
            continue;
        }

        let h_event = match audio_client.set_get_eventhandle() {
            Ok(ev) => ev,
            Err(_) => {
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
        };

        let capture_client = match audio_client.get_audiocaptureclient() {
            Ok(cc) => cc,
            Err(_) => {
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
        };

        if audio_client.start_stream().is_err() {
            std::thread::sleep(Duration::from_millis(500));
            continue;
        }

        let mut sample_queue: VecDeque<f32> = VecDeque::with_capacity(FFT_SIZE * 4);
        let mut raw_bytes: VecDeque<u8> = VecDeque::with_capacity(65536);
        let mut last_emit = Instant::now();
        let mut last_audio_at = Instant::now();

        while running.load(Ordering::Relaxed) {
            // Wait up to 35ms for WASAPI audio event (handles loopback silence stalls cleanly).
            let got_event = h_event.wait_for_event(35).is_ok();

            if got_event {
                match capture_client.read_from_device_to_deque(&mut raw_bytes) {
                    Ok(_) => {
                        let frame_bytes = channels * 4;
                        while raw_bytes.len() >= frame_bytes {
                            let mut mono = 0.0f32;
                            for _ in 0..channels {
                                let b0 = raw_bytes.pop_front().unwrap_or(0);
                                let b1 = raw_bytes.pop_front().unwrap_or(0);
                                let b2 = raw_bytes.pop_front().unwrap_or(0);
                                let b3 = raw_bytes.pop_front().unwrap_or(0);
                                mono += f32::from_le_bytes([b0, b1, b2, b3]);
                            }
                            sample_queue.push_back(mono / channels as f32);
                        }
                        if sample_queue.len() > FFT_SIZE * 3 {
                            let excess = sample_queue.len() - FFT_SIZE;
                            sample_queue.drain(0..excess);
                        }
                        last_audio_at = Instant::now();
                    }
                    Err(_) => {
                        // Device invalidated (e.g., headphone switch) -> break and re-acquire.
                        break;
                    }
                }
            }

            if last_emit.elapsed() < Duration::from_millis(HOP_MS) {
                continue;
            }
            last_emit = Instant::now();

            // Silence-stall exponential decay guard
            if last_audio_at.elapsed() > Duration::from_millis(120) || sample_queue.len() < FFT_SIZE {
                smoothed.decay(0.84);
                send_frame(&channel, smoothed);
                continue;
            }

            // Copy latest FFT_SIZE samples with Hann window + compute RMS
            let start = sample_queue.len() - FFT_SIZE;
            let mut sum_sq = 0.0f32;
            for i in 0..FFT_SIZE {
                let s = sample_queue[start + i];
                sum_sq += s * s;
                input_buf[i] = s * hann[i];
            }
            let rms = (sum_sq / FFT_SIZE as f32).sqrt().min(1.0);

            if r2c.process_with_scratch(&mut input_buf, &mut spectrum, &mut scratch).is_err() {
                continue;
            }

            let hz_per_bin = sample_rate / FFT_SIZE as f32;
            let mut sub_sum = 0.0f32;
            let mut sub_cnt = 0.0f32;
            let mut bass_sum = 0.0f32;
            let mut bass_cnt = 0.0f32;
            let mut vocal_sum = 0.0f32;
            let mut vocal_cnt = 0.0f32;
            let mut air_sum = 0.0f32;
            let mut air_cnt = 0.0f32;
            let mut total_flux = 0.0f32;
            let mut vocal_flux = 0.0f32;

            for (bin, c) in spectrum.iter().enumerate() {
                let freq = bin as f32 * hz_per_bin;
                let mag = (c.re * c.re + c.im * c.im).sqrt() / (FFT_SIZE as f32 * 0.25);
                let diff = (mag - prev_mags[bin]).max(0.0);
                prev_mags[bin] = mag;

                if freq >= 20.0 && freq < 60.0 {
                    sub_sum += mag;
                    sub_cnt += 1.0;
                    total_flux += diff * 1.4;
                } else if freq >= 60.0 && freq < 250.0 {
                    bass_sum += mag;
                    bass_cnt += 1.0;
                    total_flux += diff * 1.2;
                } else if freq >= 250.0 && freq < 2000.0 {
                    vocal_sum += mag;
                    vocal_cnt += 1.0;
                    total_flux += diff * 0.7;
                    vocal_flux += diff;
                } else if freq >= 2000.0 && freq < 16000.0 {
                    air_sum += mag;
                    air_cnt += 1.0;
                    if freq < 4000.0 {
                        vocal_flux += diff * 0.6;
                    }
                }
            }

            let raw_sub = ((sub_sum / sub_cnt.max(1.0)) * 2.8).clamp(0.0, 1.0);
            let raw_bass = ((bass_sum / bass_cnt.max(1.0)) * 2.6).clamp(0.0, 1.0);
            let raw_vocals = ((vocal_sum / vocal_cnt.max(1.0)) * 3.2).clamp(0.0, 1.0);
            let raw_air = ((air_sum / air_cnt.max(1.0)) * 4.5).clamp(0.0, 1.0);

            flux_avg = flux_avg * 0.92 + total_flux * 0.08;
            vocal_flux_avg = vocal_flux_avg * 0.90 + vocal_flux * 0.10;

            let now = Instant::now();
            let beat_onset = if total_flux > (flux_avg * 1.65).max(0.18)
                && now.duration_since(last_beat_at) >= Duration::from_millis(120)
            {
                last_beat_at = now;
                1.0
            } else {
                0.0
            };

            let vocal_onset = if vocal_flux > (vocal_flux_avg * 1.55).max(0.12)
                && now.duration_since(last_vocal_at) >= Duration::from_millis(95)
            {
                last_vocal_at = now;
                1.0
            } else {
                0.0
            };

            // Fast attack, smooth musical release
            smoothed.sub_bass = smooth_band(smoothed.sub_bass, raw_sub);
            smoothed.bass = smooth_band(smoothed.bass, raw_bass);
            smoothed.vocals = smooth_band(smoothed.vocals, raw_vocals);
            smoothed.air = smooth_band(smoothed.air, raw_air);
            smoothed.rms = smooth_band(smoothed.rms, (rms * 2.2).clamp(0.0, 1.0));
            smoothed.flux = (total_flux * 1.5).clamp(0.0, 1.0);
            smoothed.beat_onset = beat_onset;
            smoothed.vocal_onset = vocal_onset;

            send_frame(&channel, smoothed);
        }

        let _ = audio_client.stop_stream();
    }
}

#[cfg(windows)]
fn smooth_band(prev: f32, next: f32) -> f32 {
    let alpha = if next > prev { 0.55 } else { 0.22 };
    prev + (next - prev) * alpha
}

#[cfg(not(windows))]
fn run_capture_loop(
    running: Arc<AtomicBool>,
    _channel: Arc<Mutex<Option<Channel<InvokeResponseBody>>>>,
) {
    running.store(false, Ordering::SeqCst);
}

#[cfg(windows)]
fn send_frame(
    channel: &Arc<Mutex<Option<Channel<InvokeResponseBody>>>>,
    frame: AudioTelemetryFrame,
) {
    let guard = channel.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(ch) = guard.as_ref() {
        let _ = ch.send(InvokeResponseBody::Raw(frame.to_le_bytes()));
    }
}
