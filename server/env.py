"""Zero-dependency .env loader for Shades Oman CRM.

Loads KEY=VALUE pairs from `<root>/.env` into `os.environ` using `setdefault`,
so real OS / systemd / cPanel / Docker environment variables always take precedence.
"""
import os


def _strip_inline_comment(value):
    in_single = in_double = False
    for i, ch in enumerate(value):
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif ch == '#' and not in_single and not in_double:
            if i == 0 or value[i - 1].isspace():
                return value[:i].rstrip()
    return value.rstrip()


def load_env(root=None, filename='.env'):
    """Populate os.environ from `<root>/<filename>` without overriding existing vars."""
    base = root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    path = os.path.join(base, filename)
    if not os.path.isfile(path):
        return False
    loaded = False
    with open(path, encoding='utf-8') as fh:
        for raw_line in fh:
            line = raw_line.strip()
            if not line or line.startswith('#'):
                continue
            if line.startswith('export ') and len(line) > 7:
                line = line[7:].lstrip()
            if '=' not in line:
                continue
            key, raw_val = line.split('=', 1)
            key = key.strip()
            if not key or not key.replace('_', '').isalnum() or key[0].isdigit():
                continue
            val = _strip_inline_comment(raw_val.strip())
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                val = val[1:-1]
            os.environ.setdefault(key, val)
            loaded = True
    return loaded
