package audio

import (
	"errors"
	"fmt"
	"strconv"
	"sync"

	"github.com/gordonklaus/portaudio"
)

type InputDevice struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Default bool   `json:"default"`
}

// The Go binding shares initialization counters and a lazy device cache.
// Serialize discovery and stream setup, without holding a lock while reading PCM.
var portAudioMu sync.Mutex

func ListInputDevices() ([]InputDevice, error) {
	portAudioMu.Lock()
	defer portAudioMu.Unlock()
	if err := portaudio.Initialize(); err != nil {
		return nil, fmt.Errorf("initialize microphone backend: %w", err)
	}
	defer portaudio.Terminate()
	devices, err := portaudio.Devices()
	if err != nil {
		return nil, err
	}
	preferred, err := portaudio.DefaultInputDevice()
	if err != nil && !errors.Is(err, portaudio.NoDefaultInputDevice) {
		return nil, err
	}
	return describeInputs(devices, preferred), nil
}

func describeInputs(devices []*portaudio.DeviceInfo, preferred *portaudio.DeviceInfo) []InputDevice {
	inputs := make([]InputDevice, 0, len(devices))
	ordinals := make(map[string]int)
	for _, d := range devices {
		if d.MaxInputChannels > 0 {
			inputs = append(inputs, InputDevice{ID: nextInputID(d.Name, ordinals), Name: d.Name, Default: d == preferred})
		}
	}
	return inputs
}

// Count only same-named inputs so unrelated devices can appear or disappear
// without changing a saved selection.
func nextInputID(name string, ordinals map[string]int) string {
	ordinals[name]++
	return strconv.Itoa(ordinals[name]) + ":" + name
}

func findInputDevice(devices []*portaudio.DeviceInfo, id string) *portaudio.DeviceInfo {
	var byName *portaudio.DeviceInfo
	ordinals := make(map[string]int)
	for _, d := range devices {
		if d.MaxInputChannels <= 0 {
			continue
		}
		if nextInputID(d.Name, ordinals) == id {
			return d
		}
		if byName == nil && d.Name == id {
			byName = d
		}
	}
	return byName
}
