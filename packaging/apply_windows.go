// Run from the per-user update cache so MSI can replace the whole installation.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
)

func apply() error {
	if len(os.Args) != 4 {
		return errors.New("expected parent PID, MSI and SHA-256")
	}
	pid, err := strconv.ParseUint(os.Args[1], 10, 32)
	if err != nil {
		return err
	}
	handle, err := syscall.OpenProcess(syscall.SYNCHRONIZE, false, uint32(pid))
	if err == nil {
		defer syscall.CloseHandle(handle)
		status, waitErr := syscall.WaitForSingleObject(handle, 60000)
		if waitErr != nil || status != syscall.WAIT_OBJECT_0 {
			return fmt.Errorf("waiting for application exit: status %d, %v", status, waitErr)
		}
	} else if err != syscall.Errno(87) { // ERROR_INVALID_PARAMETER: parent already exited.
		return err
	}
	msi := os.Args[2]
	file, err := os.Open(msi)
	if err != nil {
		return err
	}
	digest := sha256.New()
	_, err = io.Copy(digest, file)
	file.Close()
	if err != nil {
		return err
	}
	if hex.EncodeToString(digest.Sum(nil)) != os.Args[3] {
		return errors.New("MSI checksum mismatch")
	}
	installer := filepath.Join(os.Getenv("SystemRoot"), "System32", "msiexec.exe")
	cmd := exec.Command(installer, "/i", msi, "/qn", "/norestart", "MSIRESTARTMANAGERCONTROL=Disable",
		"REBOOT=ReallySuppress", "/L*v", filepath.Join(filepath.Dir(msi), "install.log"))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("msiexec: %w", err)
	}
	return os.Remove(msi)
}

func main() {
	if err := apply(); err != nil {
		os.WriteFile("apply-error.log", []byte(err.Error()), 0600)
		os.Exit(1)
	}
	os.Remove("apply-error.log")
}
