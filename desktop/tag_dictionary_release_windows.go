//go:build windows

package main

import (
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

const (
	dictionaryGitHubRepo     = "ffdkj/ffdkj-Danbooru_Tag-Chinese-English-Translation-Table"
	dictionaryAPI            = "https://api.github.com/repos/" + dictionaryGitHubRepo
	dictionaryRaw            = "https://raw.githubusercontent.com/" + dictionaryGitHubRepo + "/"
	dictionaryRevisionLayout = "20060102150405"
	dictionaryMaxBytes       = 100 << 20
)

var (
	dictionaryGitSHA          = regexp.MustCompile("^[a-f0-9]{40}$")
	dictionaryFilename        = regexp.MustCompile("^tag-([0-9]{14})-([a-f0-9]{40})\\.sqlite$")
	currentDictionarySnapshot = dictionarySnapshot{
		Revision: "20261201192439",
		Digest:   "9364e1b117b211234ef2b0f9c8aa457739e900c7",
		Bytes:    25174016,
		URL:      dictionaryRaw + "650f41c0419a8575108cd789f7e664b017202124/tag.sqlite",
	}
)

type dictionarySnapshot struct {
	Revision string
	Digest   string
	Bytes    int64
	URL      string
	Label    string
}

func (snapshot dictionarySnapshot) version() string {
	if snapshot.Label != "" {
		return snapshot.Label
	}
	date, err := time.Parse(dictionaryRevisionLayout, snapshot.Revision)
	if err != nil {
		return ""
	}
	return date.Add(8 * time.Hour).Format("2006-01-02")
}

func (snapshot dictionarySnapshot) filename() string {
	return "tag-" + snapshot.Revision + "-" + snapshot.Digest + ".sqlite"
}

func dictionarySnapshotFromFilename(name string, size int64) (dictionarySnapshot, bool) {
	match := dictionaryFilename.FindStringSubmatch(name)
	if match == nil || size <= 0 || size > dictionaryMaxBytes {
		return dictionarySnapshot{}, false
	}
	if _, err := time.Parse(dictionaryRevisionLayout, match[1]); err != nil {
		return dictionarySnapshot{}, false
	}
	return dictionarySnapshot{Revision: match[1], Digest: match[2], Bytes: size}, true
}

func dictionaryManagedName(name string) bool {
	return name == "tag.sqlite" || dictionaryFilename.MatchString(name)
}

func dictionaryInstalledPath(directory string) string {
	entries, _ := os.ReadDir(directory)
	for i := len(entries) - 1; i >= 0; i-- {
		entry := entries[i]
		if entry.Type().IsRegular() && dictionaryFilename.MatchString(entry.Name()) {
			return filepath.Join(directory, entry.Name())
		}
	}
	return filepath.Join(directory, "tag.sqlite")
}

func removeDictionarySnapshots(directory, keep string) error {
	entries, err := os.ReadDir(directory)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		name := entry.Name()
		if name != keep && entry.Type().IsRegular() && dictionaryManagedName(name) {
			if err := os.Remove(filepath.Join(directory, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
				return err
			}
		}
	}
	return nil
}

func (d *desktopDictionary) latestSnapshot(ctx context.Context) (dictionarySnapshot, error) {
	ctx, cancel := context.WithTimeout(ctx, 22*time.Second)
	defer cancel()

	var commits []struct {
		SHA    string
		Commit struct {
			Committer struct{ Date time.Time }
		}
	}
	if err := d.readDictionaryMetadata(ctx, "/commits?sha=main&path=tag.sqlite&per_page=1", &commits); err != nil {
		return dictionarySnapshot{}, err
	}
	if len(commits) != 1 || !dictionaryGitSHA.MatchString(commits[0].SHA) || commits[0].Commit.Committer.Date.IsZero() {
		return dictionarySnapshot{}, errors.New("词典仓库返回了无效的提交信息")
	}
	ref := commits[0].SHA
	date := commits[0].Commit.Committer.Date.UTC().Format(dictionaryRevisionLayout)
	var file struct {
		SHA  string
		Size int64
		Type string
	}
	if err := d.readDictionaryMetadata(ctx, "/contents/tag.sqlite?ref="+ref, &file); err != nil {
		return dictionarySnapshot{}, err
	}
	if file.Type != "file" || !dictionaryGitSHA.MatchString(file.SHA) || file.Size <= 0 || file.Size > dictionaryMaxBytes {
		return dictionarySnapshot{}, errors.New("词典仓库返回了无效的文件信息")
	}
	return dictionarySnapshot{Revision: date, Digest: file.SHA, Bytes: file.Size, URL: dictionaryRaw + ref + "/tag.sqlite"}, nil
}

func (d *desktopDictionary) readDictionaryMetadata(ctx context.Context, path string, target any) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, dictionaryAPI+path, nil)
	if err != nil {
		return err
	}
	request.Header.Set("Accept", "application/vnd.github.object+json")
	request.Header.Set("Cache-Control", "no-cache")
	request.Header.Set("User-Agent", "NAI-Pocket-Library-Tag-Dictionary")
	client := *d.client
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("词典仓库返回 HTTP %d", response.StatusCode)
	}
	data, err := readLimited(response.Body, 128<<10)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, target)
}

func validateDesktopDictionarySnapshot(filename string, snapshot dictionarySnapshot) (string, error) {
	info, err := os.Stat(filename)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() || info.Size() != snapshot.Bytes {
		return "", errors.New("词典文件大小与发行信息不一致")
	}
	file, err := os.Open(filename)
	if err != nil {
		return "", err
	}
	defer file.Close()
	checksum := sha256.New()
	if len(snapshot.Digest) == 40 {
		checksum = sha1.New()
		fmt.Fprintf(checksum, "blob %d\x00", snapshot.Bytes)
	}
	if _, err := io.Copy(checksum, file); err != nil {
		return "", err
	}
	if hex.EncodeToString(checksum.Sum(nil)) != snapshot.Digest {
		return "", errors.New("词典内容与发行校验值不一致")
	}
	return desktopDictionaryTable(filename)
}
