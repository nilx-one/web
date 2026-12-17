# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""A minimal binary glTF writer with canonical float precision."""
import json
import struct

import numpy as np


class Glb:
    def __init__(self):
        self.data = bytearray()
        self.doc = {"asset": {"version": "2.0", "generator": "nilx-one avatar studio",
                              "copyright": "© 2026 aiaiaiai · aiaiaiai.org"},
                    "accessors": [], "bufferViews": []}

    def accessor(self, data, kind, component=5126, bounds=False):
        # Canonical export precision removes CPU/libm rounding noise, including
        # signed zero. Positions retain 0.1 micrometre resolution.
        if component == 5126:
            data = np.round(data.astype(np.float64), 7).astype("<f4")
            data[data == 0] = 0
        data = np.ascontiguousarray(data)
        while len(self.data) % 4:
            self.data.append(0)
        views, accessors = self.doc["bufferViews"], self.doc["accessors"]
        views.append({"buffer": 0, "byteOffset": len(self.data), "byteLength": data.nbytes})
        self.data.extend(data.tobytes())
        value = {"bufferView": len(views) - 1, "componentType": component,
                 "count": len(data), "type": kind}
        if bounds:
            value.update(min=np.atleast_1d(data.min(axis=0)).tolist(), max=np.atleast_1d(data.max(axis=0)).tolist())
        accessors.append(value)
        return len(accessors) - 1

    def write(self, path):
        self.doc["buffers"] = [{"byteLength": len(self.data)}]
        raw = json.dumps(self.doc, separators=(",", ":"), ensure_ascii=False).encode()
        raw += b" " * (-len(raw) % 4)
        self.data.extend(b"\0" * (-len(self.data) % 4))
        path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(raw) + len(self.data))
                         + struct.pack("<II", len(raw), 0x4E4F534A) + raw
                         + struct.pack("<II", len(self.data), 0x004E4942) + self.data)
