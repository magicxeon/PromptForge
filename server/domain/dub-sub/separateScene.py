"""Render the music and effects bed for a dubbed export at 48 kHz."""
import sys
from pathlib import Path

import numpy as np
import soundfile as sf


def separate(runtime, input_file, output_file):
    import torch
    sys.path.insert(0, str(runtime))
    from bandit_infer import BanditSession

    with BanditSession(
        "v2-multi",
        device="cuda",
        checkpoint_path=runtime / "checkpoint-multi.ckpt",
        checkpoint_sha256="abcfccf65446752a057f4a302c941479a54b7560ebf8d7bca039d2ea98e64cfc",
    ) as model, sf.SoundFile(input_file) as source, sf.SoundFile(
        output_file, "w", samplerate=48000, channels=2, subtype="FLOAT"
    ) as dest:
        # Retain context on either side of chunk boundaries for long films.
        block = 48000 * 48
        context = 48000 * 8
        channelwise = False
        for start in range(0, len(source), block):
            end = min(start + block, len(source))
            left = max(start - context, 0)
            source.seek(left)
            samples = source.read(min(end + context, len(source)) - left, dtype="float32")
            def bed(channels):
                stems = model.infer(channels, sample_rate=source.samplerate)
                return (stems["music"] + stems["effects"])[:, start-left:end-left]

            if not channelwise:
                try:
                    scene = bed(samples.T).T
                except torch.OutOfMemoryError:
                    channelwise = True
            if channelwise:
                # v2 infers each channel independently. Retry the same samples
                # outside the exception scope so failed CUDA tensors are released.
                torch.cuda.empty_cache()
                scene = np.column_stack([bed(channel)[0] for channel in samples.T])
            if len(scene) != end - start or not np.isfinite(scene).all():
                raise ValueError("invalid scene audio")
            dest.write(scene)


if __name__ == "__main__":
    separate(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
