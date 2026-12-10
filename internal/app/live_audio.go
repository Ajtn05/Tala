package app

import (
	"bufio"
	"context"
	"encoding/binary"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"time"

	"tala/internal/audio"
	"tala/internal/media"
	"tala/internal/transcriber"
)

const liveAudioRate = transcriber.SampleRate

// liveAudioRecorder captures opt-in mono 16 kHz PCM into a temporary WAV file
// and optionally transcodes it to M4A via FFmpeg when the recording completes.
type liveAudioRecorder struct {
	mu      sync.Mutex
	file    *os.File
	writer  *bufio.Writer
	path    string
	base    int64
	mix     []float32
	written uint32
	closed  bool
}

func newLiveAudioRecorder() (*liveAudioRecorder, error) {
	f, err := os.CreateTemp("", "tala-live-*.wav")
	if err != nil {
		return nil, err
	}
	w := bufio.NewWriterSize(f, 64*1024)
	var header [44]byte
	if _, err := w.Write(header[:]); err != nil {
		f.Close()
		os.Remove(f.Name())
		return nil, err
	}
	return &liveAudioRecorder{
		file:   f,
		writer: w,
		path:   f.Name(),
	}, nil
}

func (r *liveAudioRecorder) appendFrame(frame audio.Frame) {
	if r == nil || len(frame.Samples) == 0 || frame.Rate <= 0 {
		return
	}
	samples := resampleMono16k(frame.Samples, frame.Rate)
	startSample := int64(math.Round(frame.Start.Seconds() * liveAudioRate))
	if startSample < 0 {
		startSample = 0
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	if startSample < r.base {
		skip := r.base - startSample
		if skip >= int64(len(samples)) {
			return
		}
		samples = samples[skip:]
		startSample = r.base
	}
	offset := int(startSample - r.base)
	need := offset + len(samples)
	if need > len(r.mix) {
		grow := make([]float32, need)
		copy(grow, r.mix)
		r.mix = grow
	}
	for i, v := range samples {
		r.mix[offset+i] += v
	}
	// Keep up to 2 seconds buffered in RAM so interleaved Mic and System Audio
	// frames mix cleanly before flushing sequential samples to disk.
	const lagSamples = liveAudioRate * 2
	if len(r.mix) > lagSamples {
		flushCount := len(r.mix) - lagSamples
		r.writeSamplesLocked(r.mix[:flushCount])
		remaining := copy(r.mix, r.mix[flushCount:])
		r.mix = r.mix[:remaining]
		r.base += int64(flushCount)
	}
}

func (r *liveAudioRecorder) writeSamplesLocked(samples []float32) {
	var buf [2]byte
	for _, s := range samples {
		if s > 1 {
			s = 1
		} else if s < -1 {
			s = -1
		}
		binary.LittleEndian.PutUint16(buf[:], uint16(int16(math.Round(float64(s)*32767))))
		_, _ = r.writer.Write(buf[:])
		r.written += 2
	}
}

func (r *liveAudioRecorder) closeFileLocked() error {
	if r.closed {
		return nil
	}
	r.closed = true
	if len(r.mix) > 0 {
		r.writeSamplesLocked(r.mix)
		r.mix = nil
	}
	if err := r.writer.Flush(); err != nil {
		_ = r.file.Close()
		return err
	}
	header := buildWAVHeader(liveAudioRate, r.written)
	if _, err := r.file.WriteAt(header[:], 0); err != nil {
		_ = r.file.Close()
		return err
	}
	return r.file.Close()
}

func (r *liveAudioRecorder) discard() {
	if r == nil {
		return
	}
	r.mu.Lock()
	_ = r.closeFileLocked()
	path := r.path
	r.mu.Unlock()
	if path != "" {
		_ = os.Remove(path)
	}
}

func (r *liveAudioRecorder) finish(ctx context.Context, destDir string) (string, error) {
	return r.finishWithTool(ctx, destDir, media.Tool)
}

func (r *liveAudioRecorder) finishWithTool(ctx context.Context, destDir string, lookup func(string) (string, error)) (string, error) {
	if r == nil {
		return "", nil
	}
	r.mu.Lock()
	err := r.closeFileLocked()
	tmpPath := r.path
	written := r.written
	r.mu.Unlock()
	if tmpPath != "" {
		defer os.Remove(tmpPath)
	}
	if err != nil {
		return "", err
	}
	if written == 0 {
		return "", nil
	}
	if err := os.MkdirAll(destDir, 0700); err != nil {
		return "", err
	}
	if lookup != nil {
		if ffmpeg, toolErr := lookup("ffmpeg"); toolErr == nil {
			dest := filepath.Join(destDir, "recording.m4a")
			convCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
			defer cancel()
			cmd := exec.CommandContext(convCtx, ffmpeg, "-y", "-v", "error", "-i", tmpPath, "-c:a", "aac", "-b:a", "64k", dest)
			if cmd.Run() == nil {
				return dest, nil
			}
			_ = os.Remove(dest)
		}
	}
	dest := filepath.Join(destDir, "recording.wav")
	if err := copyFile(ctx, tmpPath, dest); err != nil {
		return "", err
	}
	return dest, nil
}

func buildWAVHeader(sampleRate uint32, dataBytes uint32) [44]byte {
	var h [44]byte
	copy(h[0:4], "RIFF")
	binary.LittleEndian.PutUint32(h[4:8], 36+dataBytes)
	copy(h[8:12], "WAVE")
	copy(h[12:16], "fmt ")
	binary.LittleEndian.PutUint32(h[16:20], 16)
	binary.LittleEndian.PutUint16(h[20:22], 1) // PCM
	binary.LittleEndian.PutUint16(h[22:24], 1) // mono
	binary.LittleEndian.PutUint32(h[24:28], sampleRate)
	binary.LittleEndian.PutUint32(h[28:32], sampleRate*2)
	binary.LittleEndian.PutUint16(h[32:34], 2)
	binary.LittleEndian.PutUint16(h[34:36], 16)
	copy(h[36:40], "data")
	binary.LittleEndian.PutUint32(h[40:44], dataBytes)
	return h
}

func resampleMono16k(input []float32, rate int) []float32 {
	if rate == liveAudioRate {
		return input
	}
	step := int64(rate)
	limit := int64(len(input)) * liveAudioRate
	output := make([]float32, (limit+step-1)/step)
	for i := range output {
		start := int64(i) * step
		end := min(start+step, limit)
		sum := 0.0
		for j := start / liveAudioRate; j*liveAudioRate < end; j++ {
			width := min(end, (j+1)*liveAudioRate) - max(start, j*liveAudioRate)
			sum += float64(width) * float64(input[j])
		}
		output[i] = float32(sum / float64(end-start))
	}
	return output
}
