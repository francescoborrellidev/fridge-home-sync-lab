// Storage failures in the device runtime.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBox, type Box } from '../../shared/store.ts';
import { createDevice } from '../../src/sync/device.ts';
import { emptyDevice, type DeviceState, type Transport } from '../../src/sync/engine.ts';
import { MILK } from '../fixtures.ts';

const idle: Transport = {
  send: () => new Promise(() => undefined),
  list: () => Promise.resolve([]),
};
let broken: { read: boolean; write: boolean };
let box: Box<DeviceState>;

beforeEach(() => {
  vi.useFakeTimers();
  // Node 22 has no Web Locks.
  vi.stubGlobal('navigator', { locks: { request: (_: string, task: () => unknown) => task() } });
  const memory = memoryBox(emptyDevice([]));
  broken = { read: false, write: false };
  const gone = () => Promise.reject(new Error('[test] storage is gone'));
  box = {
    read: () => (broken.read ? gone() : memory.read()),
    update: (change) => (broken.write ? gone() : memory.update(change)),
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const device = () =>
  createDevice(
    'alex',
    box,
    () => idle,
    () => undefined,
  );
const add = { itemId: 'milk', baseVersion: 0, before: null, after: MILK };

describe('storage failures', () => {
  it('reports a switch that could not be saved and puts it back', async () => {
    const phone = device();
    await phone.refresh();
    broken.write = true;
    await expect(phone.setOnline(false)).rejects.toThrow('gone');
    expect(phone.snapshot().data?.online).toBe(true);
  });

  it('does not report a saved change as lost when reading it back fails', async () => {
    const phone = device();
    broken.read = true;
    await expect(phone.change(add)).resolves.toBeUndefined();
    broken.read = false;
    expect((await box.read()).outbox).toHaveLength(1);
  });

  it('keeps retrying after storage fails during a sync', async () => {
    const phone = device();
    phone.start();
    await vi.advanceTimersByTimeAsync(0);
    broken.read = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(phone.snapshot().error).toContain('gone');
    broken.read = false;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(phone.snapshot().error).toBeNull();
    phone.stop();
  });
});
