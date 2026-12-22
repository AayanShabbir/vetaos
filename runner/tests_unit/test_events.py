from veta_runner.engine import split_event_data


def test_split_event_data_bytes_limit():
    short = "hello"
    assert split_event_data(short) == [short]
    line = "x" * 20000
    chunks = split_event_data(line)
    assert "".join(chunks) == line
    assert all(len(chunk.encode("utf-8")) <= 8192 for chunk in chunks)
    mixed = "é" * 5000
    chunks = split_event_data(mixed, 8192)
    assert "".join(chunks) == mixed
    assert all(len(chunk.encode("utf-8")) <= 8192 for chunk in chunks)
