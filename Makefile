.DEFAULT_GOAL := build
GO := $(if $(wildcard .tools/go/bin/go),.tools/go/bin/go,go)
PNPM := $(if $(shell command -v pnpm 2>/dev/null),pnpm,npm)
NATIVE := $(CURDIR)/third_party
WHISPER := $(NATIVE)/whisper.cpp
WBUILD := $(NATIVE)/build-whisper
PORTAUDIO := $(NATIVE)/portaudio
PABUILD := $(NATIVE)/build-portaudio

export CGO_ENABLED := 1
export PKG_CONFIG_PATH := $(PABUILD):$(PKG_CONFIG_PATH)
export CGO_CFLAGS := -I$(WHISPER)/include -I$(WHISPER)/ggml/include
export CGO_LDFLAGS = -L$(WBUILD)/src -L$(WBUILD)/ggml/src -L$(WBUILD)/ggml/src/ggml-metal -L$(WBUILD)/ggml/src/ggml-blas
ifeq ($(shell uname -s),Darwin)
WBUILD := $(NATIVE)/build-whisper-metal
export MACOSX_DEPLOYMENT_TARGET := 14.2
export CGO_LDFLAGS += -framework Foundation -framework Metal -framework MetalKit -framework Accelerate -framework CoreAudio -framework AudioToolbox -framework AudioUnit -framework CoreServices
endif

.PHONY: build setup test test-ui test-summary bundle package web-install web-build web-dev
web-install:
	cd web && $(PNPM) install

web-build:
	cd web && $(PNPM) run build

web-dev:
	cd web && $(PNPM) run dev

ifeq ($(shell uname -s),Darwin)
build test: web-build
endif

build:
	$(GO) build -o tala ./cmd/tala

setup:
	bash scripts/native.sh

test:
	$(GO) test ./...

test-ui:
	cd web && $(PNPM) run test

test-summary:
	$(GO) test ./internal/app -run '^TestMeetingLocalSummaryIntegration$$' -count=1 -v

bundle: build
	TALA_GO="$(GO)" bash scripts/bundle.sh

ifeq ($(shell uname -s),Darwin)
package: bundle
else
package: build
endif
	TALA_GO="$(GO)" bash scripts/package.sh

NOTES_LAB_DIR := $(CURDIR)/experiments/notes-lab
TALA_TEST_SUMMARY_RUNTIME ?= $(CURDIR)/third_party/build-llama/bin/llama-server
TALA_TEST_SUMMARY_MODEL ?= $(HOME)/Library/Application Support/Tala/models/qwen3.5-4b-Q4_K_M.gguf
TALA_NOTES_LAB_RESULT ?= $(NOTES_LAB_DIR)/.local/run.json

.PHONY: notes-lab-generate notes-lab
notes-lab-generate:
	TALA_TEST_SUMMARY_RUNTIME="$(TALA_TEST_SUMMARY_RUNTIME)" TALA_TEST_SUMMARY_MODEL="$(TALA_TEST_SUMMARY_MODEL)" TALA_NOTES_LAB_RESULT="$(TALA_NOTES_LAB_RESULT)" \
		$(GO) test ./internal/app -run '^TestMeetingNotesLab$$' -count=1 -v -timeout 30m

notes-lab:
	$(GO) run ./experiments/notes-lab -run "$(TALA_NOTES_LAB_RESULT)"
