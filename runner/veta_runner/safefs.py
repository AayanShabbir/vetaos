"""Host-safe readers for files a container could write. No link is followed, nothing blocks, size is bounded."""
import errno
import os
import stat
from pathlib import Path


class UnsafeFileError(Exception):
    pass


def read_regular_file(root, relative, max_bytes: int) -> bytes:
    """Read one regular file below `root` with no link on the way, at most `max_bytes` bytes."""
    root = os.fspath(root)
    relative = Path(relative)
    if relative.is_absolute() or not relative.parts:
        raise UnsafeFileError("path is not below the root folder")
    parts = relative.parts
    for part in parts:
        if part in ("", ".", ".."):
            raise UnsafeFileError("path is not below the root folder")
    flags_dir = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    try:
        dir_fd = os.open(root, flags_dir)
    except OSError as exc:
        raise UnsafeFileError(f"root folder cannot be opened as a plain folder: {args_reason(exc)}") from exc
    file_fd = None
    try:
        for part in parts[:-1]:
            try:
                next_fd = os.open(part, flags_dir, dir_fd=dir_fd)
            except OSError as exc:
                raise UnsafeFileError(f"{part}: not a plain folder: {args_reason(exc)}") from exc
            os.close(dir_fd)
            dir_fd = next_fd
        try:
            file_fd = os.open(
                parts[-1],
                os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC,
                dir_fd=dir_fd,
            )
        except OSError as exc:
            raise UnsafeFileError(f"{parts[-1]}: not a plain file: {args_reason(exc)}") from exc
    finally:
        os.close(dir_fd)
    try:
        info = os.fstat(file_fd)
        if not stat.S_ISREG(info.st_mode):
            raise UnsafeFileError("not a regular file")
        chunks = []
        remaining = max_bytes + 1
        while remaining > 0:
            chunk = os.read(file_fd, min(65536, remaining))
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
    finally:
        os.close(file_fd)
    data = b"".join(chunks)
    if len(data) > max_bytes:
        raise UnsafeFileError(f"larger than {max_bytes} bytes")
    return data


def args_reason(exc: OSError) -> str:
    if exc.errno == errno.ELOOP:
        return "it is a link"
    if exc.errno in (errno.ENOTDIR, errno.ENOENT, errno.ENXIO, errno.EACCES, errno.ENAMETOOLONG):
        return exc.strerror or f"errno {exc.errno}"
    return exc.strerror or f"errno {exc.errno}"
