"""
Reads the package name and version of an Android APK, so an uploaded phone
app can be offered to the phones without anyone typing its version.

An APK is a zip whose AndroidManifest.xml is compiled to Android's binary XML.
Only what the <manifest> element says is read: package, versionCode,
versionName. Standard library only.
"""
import struct
import zipfile
from typing import Dict, List, Optional

_RES_STRING_POOL = 0x0001
_RES_XML_RESOURCE_MAP = 0x0180
_RES_XML_START_ELEMENT = 0x0102

_UTF8_FLAG = 0x100
_TYPE_STRING = 0x03
_TYPE_INT_DEC = 0x10
_TYPE_INT_HEX = 0x11

# aapt2 may leave attribute names empty and name them by resource id only.
_ATTR_IDS = {0x0101021B: 'versionCode', 0x0101021C: 'versionName'}


class ApkError(ValueError):
    """Not an APK this reader understands, said for the person uploading it."""


def _strings(data: bytes, offset: int) -> List[str]:
    _, header_size, _ = struct.unpack_from('<HHI', data, offset)
    count, _, flags, strings_start, _ = struct.unpack_from('<IIIII', data, offset + 8)
    utf8 = bool(flags & _UTF8_FLAG)
    offsets = struct.unpack_from(f'<{count}I', data, offset + header_size)
    base = offset + strings_start
    result = []
    for o in offsets:
        p = base + o
        if utf8:
            # Two lengths, each one or two bytes: UTF-16 units, then bytes.
            n = data[p]; p += 2 if n & 0x80 else 1
            n = data[p]
            if n & 0x80:
                n = ((n & 0x7F) << 8) | data[p + 1]; p += 2
            else:
                p += 1
            result.append(data[p:p + n].decode('utf-8', errors='replace'))
        else:
            n = struct.unpack_from('<H', data, p)[0]; p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | struct.unpack_from('<H', data, p)[0]; p += 2
            result.append(data[p:p + n * 2].decode('utf-16-le', errors='replace'))
    return result


def manifest_info(manifest: bytes) -> Dict[str, Optional[object]]:
    """package, version_code and version_name of a binary AndroidManifest.xml."""
    if len(manifest) < 8 or struct.unpack_from('<H', manifest, 0)[0] != 0x0003:
        raise ApkError("The file has no readable Android manifest")
    strings: List[str] = []
    res_ids: List[int] = []
    p = struct.unpack_from('<H', manifest, 2)[0]
    while p + 8 <= len(manifest):
        chunk_type, header_size, size = struct.unpack_from('<HHI', manifest, p)
        if size < 8:
            break
        if chunk_type == _RES_STRING_POOL:
            strings = _strings(manifest, p)
        elif chunk_type == _RES_XML_RESOURCE_MAP:
            res_ids = list(struct.unpack_from(f'<{(size - header_size) // 4}I', manifest, p + header_size))
        elif chunk_type == _RES_XML_START_ELEMENT:
            ext = p + header_size
            _, name_idx, attr_start, attr_size, attr_count = struct.unpack_from('<iiHHH', manifest, ext)
            if strings[name_idx] != 'manifest':
                break
            info: Dict[str, Optional[object]] = {'package': None, 'version_code': None, 'version_name': None}
            for i in range(attr_count):
                a = ext + attr_start + i * attr_size
                _, a_name, a_raw, _, _, a_type, a_data = struct.unpack_from('<iiiHBBI', manifest, a)
                name = strings[a_name] if 0 <= a_name < len(strings) else ''
                if not name and 0 <= a_name < len(res_ids):
                    name = _ATTR_IDS.get(res_ids[a_name], '')
                if a_type == _TYPE_STRING or a_raw >= 0:
                    value: object = strings[a_raw] if 0 <= a_raw < len(strings) else strings[a_data]
                elif a_type in (_TYPE_INT_DEC, _TYPE_INT_HEX):
                    value = a_data
                else:
                    value = a_data
                if name == 'package':
                    info['package'] = value
                elif name == 'versionCode':
                    info['version_code'] = int(value)
                elif name == 'versionName':
                    info['version_name'] = str(value)
            return info
        p += size
    raise ApkError("The file's Android manifest has no <manifest> element")


def apk_info(path: str) -> Dict[str, Optional[object]]:
    try:
        with zipfile.ZipFile(path) as z:
            manifest = z.read('AndroidManifest.xml')
    except (zipfile.BadZipFile, KeyError):
        raise ApkError("This is not an Android app (.apk) file")
    try:
        return manifest_info(manifest)
    except (struct.error, IndexError, UnicodeDecodeError):
        raise ApkError("The file's Android manifest could not be read")
