package main

import (
	"bytes"
	"compress/gzip"
	"embed"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	hfStudyRoute = "/api/hf-study/"
	hfStudyRow   = 14
	hfStudyNAIA  = "8f951e715eecb9c79276a2264de1e8a2bc72e863"
	hfStudyTests = "829c06e55f06516bf581697138cca83dcd015764"
	hfStudyRoot  = "https://huggingface.co/baqu2213/PoemForSmallFThings/resolve/" + hfStudyNAIA + "/NAIA/2026/"
	hfStudyArca  = "https://huggingface.co/datasets/okawaritsuika/nai-shared-styles/resolve/" + hfStudyTests + "/"
)

//go:embed studies/hf-*.json.gz
var studyCatalogs embed.FS

//go:embed studies/hf-map.bin
var studyRanges []byte

type studyArchive struct {
	url, commit string
	size        int64
}

var studyArchives = map[byte]studyArchive{
	'v': {hfStudyRoot + "NAIA_style_variants_261026.json", hfStudyNAIA, 374610152},
	'c': {hfStudyRoot + "NAIA_character_pack_261022.json", hfStudyNAIA, 439178778},
	'b': {hfStudyArca + "style_test_d79b7ac88db758808a2cf316913635a6.zip", hfStudyTests, 89203542},
	'f': {hfStudyArca + "style_test_285f61b81a664dfd8ccbbbd0988d4a9c.zip", hfStudyTests, 129311667},
	'm': {hfStudyArca + "style_test_aa58a002e8df4e069aa1e0a9888db2c3.zip", hfStudyTests, 120417411},
	'd': {hfStudyArca + "dictionary-images-webp-q90-v1.zip", hfStudyTests, 139530777},
}

func (lib *communityZip) serveStudy(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, hfStudyRoute)
	w.Header().Set("Cache-Control", "private, no-store")
	switch name {
	case "roles", "weights", "b", "f", "m", "dictionary":
		packed, err := studyCatalogs.ReadFile("studies/hf-" + name + ".json.gz")
		if err == nil {
			reader, e := gzip.NewReader(bytes.NewReader(packed))
			if e == nil {
				defer reader.Close()
				if data, e := readLimited(reader, 4<<20); e == nil {
					writeBytes(w, r, 200, "application/json; charset=utf-8", data)
					return
				}
			}
		}
		writeAPIFailure(w, r, 500, "资源目录缺失")
		return
	}
	id, err := strconv.Atoi(name)
	if err != nil || id < 0 || id >= len(studyRanges)/hfStudyRow || strconv.Itoa(id) != name {
		writeAPIFailure(w, r, 404, "无此资源")
		return
	}
	data, mime, err := lib.readStudy(r, id)
	if err != nil {
		writeAPIFailure(w, r, 502, "原站片段未通过检查或暂时无法连接，请重试。")
		return
	}
	writeBytes(w, r, 200, mime, data)
}

func (lib *communityZip) readStudy(r *http.Request, id int) ([]byte, string, error) {
	row := studyRanges[id*hfStudyRow:][:hfStudyRow]
	cfg, ok := studyArchives[row[0]]
	start := int64(binary.BigEndian.Uint32(row[2:]))
	n := int64(binary.BigEndian.Uint32(row[6:]))
	sum := binary.BigEndian.Uint32(row[10:])
	if !ok || n < 1 || n > 3<<20 || start > cfg.size-n || row[1] > 4 {
		return nil, "", errors.New("study span")
	}
	key := fmt.Sprintf("%s:%d:%d:%d", cfg.url, start, n, sum)
	file := filepath.Join(lib.cacheRoot, sha256Hex([]byte(key))+".image")
	valid := func(data []byte) bool { return int64(len(data)) == n && crc32.ChecksumIEEE(data) == sum }
	buf, hit := readCache(file, n)
	if !hit || !valid(buf) {
		select {
		case lib.downloads <- struct{}{}:
			defer func() { <-lib.downloads }()
		case <-r.Context().Done():
			return nil, "", r.Context().Err()
		}
		src := communityArchiveSource{client: lib.client, total: cfg.size, sourceURL: cfg.url, sourceCommit: cfg.commit}
		var e error
		buf, e = src.fetchPinnedRange(r.Context(), start, n)
		if e != nil {
			return nil, "", e
		}
		if !valid(buf) {
			return nil, "", errors.New("study checksum")
		}
		if row[1] != 2 && writeCache(file, buf) == nil {
			pruneCache(lib.cacheRoot, ".image", packCacheBudget)
		}
	}
	if row[1] == 2 {
		if !json.Valid(buf) {
			return nil, "", errors.New("invalid study payload")
		}
		return buf, "application/json; charset=utf-8", nil
	}
	if row[1] == 1 {
		decoded, err := base64.StdEncoding.DecodeString(string(buf))
		if err != nil {
			return nil, "", err
		}
		buf = decoded
	}
	mime := imageType(buf)
	if mime != []string{"image/webp", "image/webp", "", "image/jpeg", "image/png"}[row[1]] {
		return nil, "", errors.New("study format")
	}
	return buf, mime, nil
}
