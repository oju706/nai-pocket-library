package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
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

var (
	fanworkPackName  = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\\.json\\.gz$")
	fanworkShardName = regexp.MustCompile("^(v[0-9]+(\\.[0-9]+){1,2}/)?shards/(meta|chars_[0-9]+|outfits_[0-9]+)\\.json\\.gz$")
	fanworkDigest    = regexp.MustCompile("^[a-f0-9]{64}$")
)

type fanworkShardCheck struct {
	bytes int64
	hash  string
}

func validFanworkFilename(name string) bool {
	return fanworkPackName.MatchString(name) && !strings.Contains(name, "..")
}

func (app *application) serveFanworkAtlas(writer http.ResponseWriter, request *http.Request) {
	manifest := request.URL.Path == fanworkManifestRoute
	query := request.URL.Query()
	filename := query.Get("file")
	sources := [2]string{fanworkMirror, fanworkRaw}
	var shard *fanworkShardCheck
	if manifest {
		filename = "manifest.json"
		sources = [2]string{fanworkRaw, fanworkMirror}
	} else if fanworkShardName.MatchString(filename) {
		size, err := strconv.ParseInt(query.Get("bytes"), 10, 64)
		digest := query.Get("sha256")
		if err != nil || size < 1 || size > fanworkPackLimit || !fanworkDigest.MatchString(digest) {
			writeAPIFailure(writer, request, http.StatusBadRequest, "图鉴分片校验信息无效。")
			return
		}
		shard = &fanworkShardCheck{bytes: size, hash: digest}
		sources = [2]string{fanworkRaw, fanworkMirror}
	} else if !validFanworkFilename(filename) {
		writeAPIFailure(writer, request, http.StatusBadRequest, "图鉴文件名无效。")
		return
	}
	if !manifest {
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
		} else if shard != nil {
			// The repository reuses shard filenames between versions.
			address += "?sha256=" + shard.hash
		}
		if err := serveFanworkFile(writer, request, &client, address, manifest, shard); err == nil {
			return
		}
		if request.Context().Err() != nil {
			return
		}
	}
	writeAPIFailure(writer, request, http.StatusBadGateway, "暂时无法读取同人图鉴，请检查网络后重试。")
}

func serveFanworkFile(writer http.ResponseWriter, downstream *http.Request, client *http.Client, address string, manifest bool, shard *fanworkShardCheck) error {
	timeout := 2 * time.Minute
	limit := int64(fanworkPackLimit)
	if manifest {
		timeout = 8 * time.Second
		limit = 64 << 10
	} else if shard != nil {
		limit = shard.bytes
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
		(shard != nil && response.ContentLength >= 0 && response.ContentLength != shard.bytes) ||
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
			Format   string
			Meta     struct{ File string }
		}
		if json.Unmarshal(data, &index) != nil || strings.TrimSpace(index.Version) == "" {
			return errors.New("invalid fanwork manifest")
		}
		if index.Format == "sharded-v1" {
			if !fanworkShardName.MatchString(index.Meta.File) || !strings.HasSuffix(index.Meta.File, "/meta.json.gz") {
				return errors.New("invalid fanwork shard manifest")
			}
		} else if !validFanworkFilename(index.PackFile) {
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
	hash := sha256.New()
	var output io.Writer = temporary
	if shard != nil {
		output = io.MultiWriter(temporary, hash)
	}
	received, err := io.Copy(output, io.LimitReader(reader, limit+1))
	if err != nil {
		return err
	}
	if received > limit || (response.ContentLength >= 0 && received != response.ContentLength) {
		return errors.New("invalid fanwork transfer length")
	}
	if shard != nil && (received != shard.bytes || hex.EncodeToString(hash.Sum(nil)) != shard.hash) {
		return errors.New("fanwork shard does not match the manifest")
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
