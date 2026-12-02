package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	fanworkManifestRoute = "/api/fanwork-atlas/manifest"
	fanworkPackRoute     = "/api/fanwork-atlas/pack"
	fanworkRaw           = "https://raw.githubusercontent.com/oju706/fanwork-atlas/main/"
	fanworkMirror        = "https://cdn.jsdelivr.net/gh/oju706/fanwork-atlas@main/"
	fanworkPackLimit     = 40 << 20
)

var fanworkPackName = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\\.json\\.gz$")

func validFanworkFilename(name string) bool {
	return fanworkPackName.MatchString(name) && !strings.Contains(name, "..")
}

func (app *application) serveFanworkAtlas(writer http.ResponseWriter, request *http.Request) {
	manifest := request.URL.Path == fanworkManifestRoute
	filename := request.URL.Query().Get("file")
	sources := [2]string{fanworkMirror, fanworkRaw}
	if manifest {
		filename = "manifest.json"
		sources = [2]string{fanworkRaw, fanworkMirror}
	} else if !validFanworkFilename(filename) {
		writeAPIFailure(writer, request, http.StatusBadRequest, "图鉴文件名无效。")
		return
	} else {
		// Large versions may need both mirrors on a slow connection.
		_ = http.NewResponseController(writer).SetWriteDeadline(time.Now().Add(5 * time.Minute))
	}

	// Reuse the desktop's upstream transport and set a deadline for each mirror.
	client := *app.onlinePacks.client
	client.Timeout = 0
	for _, source := range sources {
		address := source + filename
		if manifest && source == fanworkRaw {
			address += "?t=" + strconv.FormatInt(time.Now().UnixMilli(), 10)
		}
		if err := serveFanworkFile(writer, request, &client, address, manifest); err == nil {
			return
		}
		if request.Context().Err() != nil {
			return
		}
	}
	writeAPIFailure(writer, request, http.StatusBadGateway, "暂时无法读取同人图鉴，请检查网络后重试。")
}

func serveFanworkFile(writer http.ResponseWriter, downstream *http.Request, client *http.Client, address string, manifest bool) error {
	timeout := 2 * time.Minute
	limit := int64(fanworkPackLimit)
	if manifest {
		timeout = 8 * time.Second
		limit = 64 << 10
	}
	ctx, cancel := context.WithTimeout(downstream.Context(), timeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	request.Header.Set("Accept-Encoding", "identity")
	request.Header.Set("User-Agent", "NAI-Pocket-Library-Desktop/"+appVersion)
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	encoding := response.Header.Get("Content-Encoding")
	if response.StatusCode != http.StatusOK || response.ContentLength > limit ||
		(encoding != "" && !strings.EqualFold(encoding, "identity")) {
		return errors.New("unexpected fanwork upstream response")
	}
	if manifest {
		data, err := readLimited(response.Body, limit)
		if err != nil {
			return err
		}
		var index struct {
			Version  string
			PackFile string
		}
		if json.Unmarshal(data, &index) != nil || strings.TrimSpace(index.Version) == "" || !validFanworkFilename(index.PackFile) {
			return errors.New("invalid fanwork manifest")
		}
		writer.Header().Set("Cache-Control", "no-store")
		writeBytes(writer, downstream, http.StatusOK, "application/json; charset=utf-8", data)
		return nil
	}

	reader := bufio.NewReader(response.Body)
	header, err := reader.Peek(2)
	if err != nil || header[0] != 0x1f || header[1] != 0x8b {
		return errors.New("invalid fanwork gzip")
	}
	// Validate the whole transfer before responding so a failed mirror can be retried
	// without keeping the compressed archive in the application's heap.
	temporary, err := os.CreateTemp("", "pocket-fanwork-*.gz")
	if err != nil {
		return err
	}
	defer func() {
		temporary.Close()
		os.Remove(temporary.Name())
	}()
	received, err := io.Copy(temporary, io.LimitReader(reader, limit+1))
	if err != nil {
		return err
	}
	if received > limit || (response.ContentLength >= 0 && received != response.ContentLength) {
		return errors.New("invalid fanwork transfer length")
	}
	if _, err := temporary.Seek(0, io.SeekStart); err != nil {
		return err
	}
	writer.Header().Set("Cache-Control", "no-store")
	writer.Header().Set("Content-Type", "application/gzip")
	writer.Header().Set("Content-Length", strconv.FormatInt(received, 10))
	writer.WriteHeader(http.StatusOK)
	if downstream.Method != http.MethodHead {
		_, _ = io.Copy(writer, temporary)
	}
	return nil
}
