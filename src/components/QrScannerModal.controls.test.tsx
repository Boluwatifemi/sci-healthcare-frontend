// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { QrScannerModal } from './QrScannerModal';

vi.mock('@zxing/browser', () => ({
  BrowserQRCodeReader: class {
    decodeFromCanvas() {
      return { getText: () => '' };
    }
  },
}));

vi.mock('@/i18n/LocaleContext', () => ({
  useLocaleContext: () => ({
    t: (key: string) =>
      ({
        'scanner.title': 'Scan voucher',
        'scanner.instructions': 'Scan a voucher',
        'scanner.switchCamera': 'Switch camera',
        'scanner.torchOn': 'Turn on torch',
        'scanner.torchOff': 'Turn off torch',
        'scanner.manualPrompt': 'Enter voucher ID',
        'scanner.manualPlaceholder': 'Voucher ID',
        'scanner.open': 'Open',
        'scanner.requestingCamera': 'Requesting camera',
        'scanner.cameraUnavailable': 'Camera unavailable',
        'scanner.torchUnavailable': 'Torch unavailable',
      })[key] ?? key,
  }),
}));

function makeCamera(deviceId: string, torch: boolean) {
  const track = {
    stop: vi.fn(),
    getCapabilities: vi.fn(() => ({ torch })),
    getSettings: vi.fn(() => ({ deviceId })),
    applyConstraints: vi.fn().mockResolvedValue(undefined),
  };
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track };
}

describe('QrScannerModal camera controls', () => {
  const originalMediaDevices = navigator.mediaDevices;

  beforeEach(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (originalMediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: originalMediaDevices,
      });
    } else {
      Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  });

  it('switches between device IDs and toggles a supported torch', async () => {
    const cameras = [makeCamera('camera-a', true), makeCamera('camera-b', true)];
    const torchTrack = cameras[0]!.track;
    const getUserMedia = vi
      .fn()
      .mockImplementation(async () => cameras.shift()!.stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'videoinput', deviceId: 'camera-a' },
          { kind: 'videoinput', deviceId: 'camera-b' },
        ]),
      },
    });

    render(<QrScannerModal open onClose={vi.fn()} onScan={vi.fn()} />);

    const switchButton = await screen.findByRole('button', {
      name: 'Switch camera',
    });
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on torch' }));
    await waitFor(() =>
      expect(torchTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      }),
    );
    fireEvent.click(switchButton);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    expect(getUserMedia.mock.calls[1]?.[0]).toMatchObject({
      video: { deviceId: { exact: 'camera-b' } },
    });
  });

  it('hides unsupported controls and keeps manual entry available', async () => {
    const camera = makeCamera('camera-a', false);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(camera.stream),
        enumerateDevices: vi
          .fn()
          .mockResolvedValue([{ kind: 'videoinput', deviceId: 'camera-a' }]),
      },
    });

    render(<QrScannerModal open onClose={vi.fn()} onScan={vi.fn()} />);

    expect(await screen.findByLabelText('Enter voucher ID')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Switch camera' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn on torch' })).toBeNull();
  });
});
