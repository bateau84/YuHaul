package scheduler

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	// Zone names never depend on the image's zone files (ARS-025 §3.1).
	_ "time/tzdata"
)

// ErrUnknownZone is returned for a time zone name YuHaul does not recognise.
var ErrUnknownZone = errors.New("scheduler: unknown time zone")

// ValidZoneName reports whether name is a recognised IANA zone name and
// returns its location (ARS-025 §3.1). System-directory variants such as
// "Local", "posix/…" and "right/…" are refused.
func ValidZoneName(name string) (*time.Location, error) {
	if !zoneNameShapeOK(name) {
		return nil, fmt.Errorf("%w: %q", ErrUnknownZone, name)
	}
	switch name {
	case "Local", "localtime", "posixrules":
		return nil, fmt.Errorf("%w: %q", ErrUnknownZone, name)
	}
	if strings.HasPrefix(name, "posix/") || strings.HasPrefix(name, "right/") {
		return nil, fmt.Errorf("%w: %q", ErrUnknownZone, name)
	}
	loc, err := time.LoadLocation(name)
	if err != nil {
		return nil, fmt.Errorf("%w: %q", ErrUnknownZone, name)
	}
	return loc, nil
}

// zoneNameShapeOK: 1–64 characters from A–Z a–z 0–9 _ + - /, in non-empty
// segments separated by single slashes.
func zoneNameShapeOK(name string) bool {
	if len(name) == 0 || len(name) > 64 {
		return false
	}
	for _, seg := range strings.Split(name, "/") {
		if seg == "" {
			return false
		}
		for _, r := range seg {
			ok := r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '_' || r == '+' || r == '-'
			if !ok {
				return false
			}
		}
	}
	return true
}

// serverZoneName derives a display name for the server location from its
// String() value (ARS-025 §7). resolve follows symbolic links; sameRules
// reports whether a candidate zone's offsets agree with the server location.
// It returns "" when no trustworthy name is known.
func serverZoneName(locName string, resolve func(string) (string, error), sameRules func(*time.Location) bool) string {
	if locName == "UTC" {
		return "UTC"
	}
	candidate := locName
	path := ""
	switch {
	case locName == "Local":
		path = "/etc/localtime"
	case strings.HasPrefix(locName, "/"):
		path = locName
	}
	if path != "" {
		target, err := resolve(path)
		if err != nil {
			return ""
		}
		i := strings.LastIndex(target, "/zoneinfo/")
		if i < 0 {
			return ""
		}
		candidate = target[i+len("/zoneinfo/"):]
	}
	loc, err := ValidZoneName(candidate)
	if err != nil || !sameRules(loc) {
		return ""
	}
	return candidate
}

// describeServerZone is serverZoneName for a real location at time now.
func describeServerZone(l *time.Location, now time.Time) string {
	return serverZoneName(l.String(), filepath.EvalSymlinks, func(c *time.Location) bool {
		for _, t := range []time.Time{now, now.Add(182 * 24 * time.Hour)} {
			_, a := t.In(l).Zone()
			_, b := t.In(c).Zone()
			if a != b {
				return false
			}
		}
		return true
	})
}

// equivalentZones reports whether a and b have the same UTC offset at every
// instant in [from, from+10 years), walking both zones' periods.
func equivalentZones(a, b *time.Location, from time.Time) bool {
	end := from.AddDate(10, 0, 0)
	for t := from; t.Before(end); {
		_, oa := t.In(a).Zone()
		_, ob := t.In(b).Zone()
		if oa != ob {
			return false
		}
		_, ea := t.In(a).ZoneBounds()
		_, eb := t.In(b).ZoneBounds()
		next := end
		if !ea.IsZero() && ea.Before(next) {
			next = ea
		}
		if !eb.IsZero() && eb.Before(next) {
			next = eb
		}
		t = next
	}
	return true
}
