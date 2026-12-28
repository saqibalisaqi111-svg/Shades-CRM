#!/usr/bin/env python3
"""Join app/src into the single page app/index.html. Run after changing anything in app/src:
    python3 app/build.py
"""
import os

here = os.path.dirname(os.path.abspath(__file__))
read = lambda name: open(os.path.join(here, 'src', name), encoding='utf-8').read()
body = ''.join(read(n) + '\n' for n in ('core.js', 'views.js', 'refresh.js', 'actions.js'))
html = read('head.html') + '<script>\n{\n' + body + '}\n</script>\n</body>\n</html>\n'
open(os.path.join(here, 'index.html'), 'w', encoding='utf-8').write(html)
print('built app/index.html', len(html), 'characters')
