import assert from 'node:assert/strict';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import {
  buildTimedEdlSegments,
  clampFrameDurationUs,
  mapSourceUsToOutputUs,
  validateExportedMp4Blob,
} from '../exportTiming';

async function runTests() {
  // 1. Long edited export (> 4 minutes = 260s) with trim, multiple cuts, and speed ramp
  {
    const { segments, totalDurationSec } = buildTimedEdlSegments(
      5,
      265,
      [
        { id: 'c1', start: 30, end: 45 },
        { id: 'c2', start: 120, end: 135 },
      ],
      [{ id: 's1', start: 150, end: 180, speed: 2.0 }]
    );

    // Kept: [5..30]=25s, [45..120]=75s, [135..150]=15s, [150..180]@2x=15s, [180..265]=85s => 215s
    assert.equal(segments.length, 5);
    assert.ok(Math.abs(totalDurationSec - 215) < 0.01, `Expected 215s, got ${totalDurationSec}`);
    assert.equal(mapSourceUsToOutputUs(35_000_000, segments), null, 'Cut frame must map to null');
    assert.equal(mapSourceUsToOutputUs(125_000_000, segments), null, 'Second cut frame must map to null');

    const beforeSpeed = mapSourceUsToOutputUs(150_000_000, segments);
    const midSpeed = mapSourceUsToOutputUs(165_000_000, segments);
    const afterSpeed = mapSourceUsToOutputUs(180_000_000, segments);
    assert.ok(beforeSpeed && midSpeed && afterSpeed);
    assert.equal(midSpeed.outUs - beforeSpeed.outUs, 7_500_000);
    assert.equal(afterSpeed.outUs - beforeSpeed.outUs, 15_000_000);
  }

  // 2. Variable-frame-rate (VFR) timestamp preservation
  {
    const { segments } = buildTimedEdlSegments(0, 10, [], []);
    const vfrSourceUs = [0, 16_667, 61_667, 143_667, 177_000];
    const mapped = vfrSourceUs.map((u) => mapSourceUsToOutputUs(u, segments)?.outUs);
    assert.deepEqual(mapped, vfrSourceUs, 'VFR presentation timestamps must be preserved 1:1 at 1x speed');
  }

  // 3. Multi-second stall duration clamping (prevents 1s / 7.6s / 31.8s sample spikes)
  {
    assert.equal(clampFrameDurationUs(1_000_000, 66_666, 33_333), 66_666);
    assert.equal(clampFrameDurationUs(7_600_000, 66_666, 33_333), 66_666);
    assert.equal(clampFrameDurationUs(31_800_000, 66_666, 33_333), 66_666);
    assert.equal(clampFrameDurationUs(0, 66_666, 33_333), 33_333);
  }

  // 4. Regression fixture: validateExportedMp4Blob rejects multi-second sample spikes (reproducing 19-22.mp4)
  {
    const badTarget = new ArrayBufferTarget();
    const badMuxer = new Muxer({
      target: badTarget,
      video: { codec: 'avc', width: 640, height: 360 },
      fastStart: 'in-memory',
    });
    const fakeAvcConfig = new Uint8Array([1, 0x4d, 0, 0x2a, 0xff, 0xe1, 0, 4, 0x67, 0x4d, 0, 0x2a, 1, 0, 2, 0x68, 0xee]);
    const fakeFrame = new Uint8Array([0, 0, 0, 2, 0x65, 0x88]);

    // Normal 33ms frames then a 7.6s stall and 31.8s stall
    const badTimestamps = [0, 33_333, 66_666, 7_666_666, 39_466_666];
    badTimestamps.forEach((ts, idx) => {
      badMuxer.addVideoChunkRaw(fakeFrame, 'key', ts, 33_333, idx === 0 ? { decoderConfig: { codec: 'avc1.4d002a', description: fakeAvcConfig } } : undefined);
    });
    badMuxer.finalize();

    const badBlob = new Blob([badTarget.buffer], { type: 'video/mp4' });
    const badRes = await validateExportedMp4Blob(badBlob, 39.5);
    assert.equal(badRes.valid, false, 'Validator must reject MP4 with 7.6s / 31.8s sample durations');
    assert.ok(badRes.stats.maxVideoSampleDurationSec > 1.5);
  }

  // 5. Healthy muxed MP4 passes validation cleanly with consistent track & sample durations
  {
    const goodTarget = new ArrayBufferTarget();
    const goodMuxer = new Muxer({
      target: goodTarget,
      video: { codec: 'avc', width: 640, height: 360 },
      audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 },
      fastStart: 'in-memory',
    });
    const fakeAvcConfig = new Uint8Array([1, 0x4d, 0, 0x2a, 0xff, 0xe1, 0, 4, 0x67, 0x4d, 0, 0x2a, 1, 0, 2, 0x68, 0xee]);
    const fakeFrame = new Uint8Array([0, 0, 0, 2, 0x65, 0x88]);
    const fakeAudio = new Uint8Array([0x21, 0x10, 0x04, 0x60]);

    for (let i = 0; i < 90; i++) {
      goodMuxer.addVideoChunkRaw(
        fakeFrame,
        i % 30 === 0 ? 'key' : 'delta',
        i * 33_333,
        33_333,
        i === 0 ? { decoderConfig: { codec: 'avc1.4d002a', description: fakeAvcConfig } } : undefined
      );
    }
    for (let a = 0; a < 140; a++) {
      goodMuxer.addAudioChunkRaw(
        fakeAudio,
        'key',
        Math.round((a * 1024 * 1_000_000) / 48000),
        Math.round((1024 * 1_000_000) / 48000),
        a === 0 ? { decoderConfig: { codec: 'mp4a.40.2', numberOfChannels: 2, sampleRate: 48000 } } : undefined
      );
    }
    goodMuxer.finalize();

    const goodBlob = new Blob([goodTarget.buffer], { type: 'video/mp4' });
    const goodRes = await validateExportedMp4Blob(goodBlob, 3.0);
    assert.equal(goodRes.valid, true, `Expected valid MP4, got errors: ${goodRes.errors.join('; ')}`);
    assert.ok(goodRes.stats.maxVideoSampleDurationSec <= 0.05);
    assert.equal(goodRes.stats.monotonicVideoTimestamps, true);
  }

  console.log('All exportTiming regression tests passed (5/5).');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
