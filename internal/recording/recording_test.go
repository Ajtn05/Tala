package recording

import (
	"context"
	"errors"
	"math"
	"reflect"
	"testing"
	"testing/synctest"
	"time"

	"tala/internal/audio"
	"tala/internal/transcriber"
)

func TestStopDrainsAndSavesFinalAudio(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	samples := make([]float32, 24000)
	for i := range samples {
		samples[i] = 0.25
	}
	input := func(ctx context.Context, send func(audio.Frame) error) error {
		if err := send(audio.Frame{Source: audio.Microphone, Rate: 48000, Start: 2 * time.Second, Samples: samples}); err != nil {
			return err
		}
		stop()
		<-ctx.Done()
		return nil
	}
	decode := func(ctx context.Context, pcm []float32) ([]transcriber.Segment, error) {
		if ctx.Err() != nil || len(pcm) != 16000 || pcm[7999] != 0.25 || pcm[8000] != 0 {
			t.Error("stop canceled inference or discarded audio before padding")
		}
		return []transcriber.Segment{{Text: "last words", Start: 100 * time.Millisecond, End: time.Second,
			TokenScores: []transcriber.TokenScore{{Start: 0, End: 4, Probability: 0.5}}}}, nil
	}
	var saved []transcriber.Segment
	duration, err := Run(ctx, input, decode, func(seg transcriber.Segment, clip []float32) error {
		if len(clip) != 8000 || clip[7999] != 0.25 {
			t.Error("review received artificial padding or lost recorded audio")
		}
		saved = append(saved, seg)
		return nil
	})
	if err != nil || duration != 2500*time.Millisecond {
		t.Fatalf("recording ended at %v: %v", duration, err)
	}
	want := transcriber.Segment{Source: audio.Microphone, Start: 2100 * time.Millisecond, End: 2500 * time.Millisecond, Text: "last words",
		TokenScores: []transcriber.TokenScore{{Start: 0, End: 4, Probability: 0.5}}}
	if len(saved) != 1 || !reflect.DeepEqual(saved[0], want) {
		t.Fatalf("saved %#v, want %#v", saved, want)
	}
}

func TestSaveFailureStopsCapture(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	writeErr := errors.New("disk full")
	input := func(ctx context.Context, send func(audio.Frame) error) error {
		samples := make([]float32, 12*16000)
		samples[0] = 0.5
		if err := send(audio.Frame{Source: audio.Microphone, Rate: 16000, Samples: samples}); err != nil {
			return err
		}
		<-ctx.Done()
		return nil
	}
	decode := func(context.Context, []float32) ([]transcriber.Segment, error) {
		return []transcriber.Segment{{Text: "test", End: time.Second}}, nil
	}
	_, err := Run(ctx, input, decode, func(transcriber.Segment, []float32) error { return writeErr })
	if !errors.Is(err, writeErr) || ctx.Err() != nil {
		t.Fatalf("capture did not stop on storage failure: %v", err)
	}
}

func TestFractionalResampleRetainsTail(t *testing.T) {
	pcm := resample([]float32{1, 1, 1, 1}, 44100)
	if len(pcm) != 2 || pcm[0] != 1 || pcm[1] != 1 {
		t.Fatalf("wrong fractional resampling: %v", pcm)
	}
}

func TestLevelMeterThrottlesEachSource(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		type reading struct {
			source string
			at     time.Duration
			rms    float32
		}
		var got []reading
		consumed := make(chan struct{})
		opts := Options{
			OnLevel: func(source string, rms float32) {
				got = append(got, reading{source, time.Since(start), rms})
			},
			OnPCM: func(audio.Frame) { consumed <- struct{}{} },
		}
		const ms = time.Millisecond
		input := func(_ context.Context, send func(audio.Frame) error) error {
			for _, event := range []struct {
				source string
				at     time.Duration
			}{
				{audio.Microphone, 0}, {audio.System, 20 * ms},
				{audio.Microphone, 99 * ms}, {audio.Microphone, 100 * ms},
				{audio.System, 119 * ms}, {audio.System, 120 * ms},
			} {
				time.Sleep(time.Until(start.Add(event.at)))
				if err := send(audio.Frame{Source: event.source, Start: event.at, Rate: 16000, Samples: []float32{-0.75, 0.25}}); err != nil {
					return err
				}
				<-consumed
			}
			return nil
		}
		decode := func(context.Context, []float32) ([]transcriber.Segment, error) { return nil, nil }
		if _, err := RunWithOptions(t.Context(), input, decode, nil, opts); err != nil {
			t.Fatal(err)
		}
		rms := float32(math.Sqrt((0.75*0.75 + 0.25*0.25) / 2))
		want := []reading{{audio.Microphone, 0, rms}, {audio.System, 20 * ms, rms},
			{audio.Microphone, 100 * ms, rms}, {audio.System, 120 * ms, rms}}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("meter readings = %v, want %v", got, want)
		}
	})
}

func TestPauseFlushesSpeechAndRemovesPausedAudio(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		const ms = time.Millisecond
		const rate = 16000
		type observedFrame struct {
			source string
			start  time.Duration
			value  float32
		}
		var tapped []observedFrame
		var paused bool
		opts := Options{
			IsPaused: func() bool { return paused },
			OnPCM: func(f audio.Frame) {
				tapped = append(tapped, observedFrame{f.Source, f.Start, f.Samples[0]})
			},
		}
		saved := make(chan transcriber.Segment, 8)
		input := func(_ context.Context, send func(audio.Frame) error) error {
			sendFrame := func(source string, start time.Duration, value float32) error {
				pcm := make([]float32, rate/10)
				for i := range pcm {
					pcm[i] = value
				}
				return send(audio.Frame{Source: source, Start: start, Rate: rate, Samples: pcm})
			}
			if err := sendFrame(audio.Microphone, 0, 0.25); err != nil {
				return err
			}
			paused = true
			if err := sendFrame(audio.Microphone, 100*ms, -1); err != nil {
				return err
			}
			// Input is still open and paused. Earlier speech must be saved now.
			select {
			case seg := <-saved:
				if seg.Start != 0 || seg.End != 100*ms || seg.Source != audio.Microphone {
					t.Errorf("pre-pause segment = %+v", seg)
				}
			case <-time.After(time.Second):
				return errors.New("pre-pause speech was not flushed")
			}
			if err := sendFrame(audio.System, 4*time.Minute, -1); err != nil {
				return err
			}
			paused = false
			if err := sendFrame(audio.Microphone, 5*time.Minute, 0.5); err != nil {
				return err
			}
			// An earlier callback timestamp can arrive second in combined mode.
			if err := sendFrame(audio.System, 5*time.Minute-20*ms, 0.75); err != nil {
				return err
			}
			if err := sendFrame(audio.System, 5*time.Minute+80*ms, 0.75); err != nil {
				return err
			}
			paused = true
			return sendFrame(audio.Microphone, 8*time.Minute, -1)
		}
		var decoded []float32
		decode := func(_ context.Context, pcm []float32) ([]transcriber.Segment, error) {
			for _, value := range pcm {
				if value < 0 {
					return nil, errors.New("paused samples reached Whisper")
				}
			}
			decoded = append(decoded, pcm[0])
			return []transcriber.Segment{{End: time.Second}}, nil
		}
		duration, err := RunWithOptions(t.Context(), input, decode, func(seg transcriber.Segment, _ []float32) error {
			saved <- seg
			return nil
		}, opts)
		if err != nil || duration != 300*ms {
			t.Fatalf("duration = %v, error = %v", duration, err)
		}
		wantPCM := []observedFrame{{audio.Microphone, 0, 0.25}, {audio.Microphone, 100 * ms, 0.5},
			{audio.System, 100 * ms, 0.75}, {audio.System, 200 * ms, 0.75}}
		if !reflect.DeepEqual(tapped, wantPCM) || !reflect.DeepEqual(decoded, []float32{0.25, 0.5, 0.75}) {
			t.Fatalf("tapped = %v, decoded = %v", tapped, decoded)
		}
		close(saved)
		var resumed []transcriber.Segment
		for seg := range saved {
			resumed = append(resumed, seg)
		}
		want := []transcriber.Segment{{Source: audio.Microphone, Start: 100 * ms, End: 200 * ms},
			{Source: audio.System, Start: 100 * ms, End: 300 * ms}}
		if !reflect.DeepEqual(resumed, want) {
			t.Fatalf("resumed segments = %+v, want %+v", resumed, want)
		}
	})
}

func TestOffsetShiftsSegmentsAndRecordedDuration(t *testing.T) {
	const offset = 3 * time.Minute
	var saved []transcriber.Segment
	input := func(_ context.Context, send func(audio.Frame) error) error {
		pcm := make([]float32, 8000)
		pcm[0] = 0.5
		return send(audio.Frame{Source: audio.System, Start: 2 * time.Second, Rate: 16000, Samples: pcm})
	}
	decode := func(context.Context, []float32) ([]transcriber.Segment, error) {
		return []transcriber.Segment{{Start: 10 * time.Millisecond, End: time.Second}}, nil
	}
	duration, err := RunWithOptions(t.Context(), input, decode, func(seg transcriber.Segment, _ []float32) error {
		saved = append(saved, seg)
		return nil
	}, Options{Offset: offset})
	want := transcriber.Segment{Source: audio.System, Start: offset + 2010*time.Millisecond, End: offset + 2500*time.Millisecond}
	if err != nil || duration != want.End || !reflect.DeepEqual(saved, []transcriber.Segment{want}) {
		t.Fatalf("duration = %v, segments = %+v, error = %v", duration, saved, err)
	}
	duration, err = RunWithOptions(t.Context(), input, nil, nil, Options{Offset: offset, IsPaused: func() bool { return true }})
	if err != nil || duration != offset {
		t.Fatalf("fully paused recording: duration = %v, error = %v", duration, err)
	}
}
