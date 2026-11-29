"""Low-cost auxiliary signals from locally available, mapped reference images."""
import csv
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from .identity import contained_path
from .imaging import phash


def artwork_pixels(image: Image.Image) -> np.ndarray:
    # shortcut: fixed artwork crop, replace after independent layout validation.
    w, h = image.size
    crop = image.crop((round(.10*w), round(.16*h), round(.90*w), round(.56*h)))
    pixels = np.asarray(crop.convert("RGB").resize((20, 16), Image.Resampling.BILINEAR))
    return cv2.cvtColor(pixels, cv2.COLOR_RGB2LAB).astype(np.float32).flatten()


class VisualReferences:
    def __init__(self, images: dict[str, Path]):
        self.positions = {}
        artwork, hashes = [], []
        for card_id, path in images.items():
            if not path.is_file():
                continue
            try:
                with Image.open(path) as source:
                    image = source.convert("RGB")
                    art, signature = artwork_pixels(image), phash(image)
            except (OSError, ValueError, Image.DecompressionBombError):
                continue
            self.positions[card_id] = len(artwork)
            artwork.append(art)
            hashes.append(signature)
        self.hashes = np.asarray(hashes)
        self.basis = None
        if len(artwork) >= 2:
            samples = np.stack(artwork)
            self.mean, self.basis = cv2.PCACompute(samples, mean=None, maxComponents=min(48,len(samples)-1))
            self.art = cv2.PCAProject(samples, self.mean, self.basis)
            self.art /= np.maximum(np.linalg.norm(self.art,axis=1,keepdims=True), 1e-8)

    def query(self, image: Image.Image) -> tuple:
        signature = phash(image)
        vector = None
        if self.basis is not None:
            vector = cv2.PCAProject(artwork_pixels(image)[None], self.mean, self.basis)[0]
            vector /= max(np.linalg.norm(vector), 1e-8)
        return signature, vector

    def orient(self, queries: list[tuple]) -> bool:
        """Prefer a footer direction only when one local reference hash is unambiguous."""
        if len(queries) != 2 or not len(self.hashes):
            return False
        distances = [np.count_nonzero(self.hashes != signature, axis=1).min() for signature,_ in queries]
        return distances[1] <= 8 and distances[0]-distances[1] >= 8

    def score(self, query: tuple, candidates: list[dict]) -> None:
        signature, vector = query
        for row in candidates:
            i = self.positions.get(row["card_id"])
            if i is not None:
                row["phash_similarity"] = float(np.mean(signature == self.hashes[i]))
                if vector is not None:
                    row["artwork_similarity"] = float(np.clip(self.art[i] @ vector, -1, 1))


@lru_cache(maxsize=2)
def local_references(data: Path, cached_images: tuple = ()) -> VisualReferences:
    paths = dict(cached_images)
    metadata = data / "metadata.csv"
    if metadata.is_file():
        with metadata.open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                paths[row["card_id"]] = contained_path(data, row["image_path"])
    return VisualReferences(paths)
