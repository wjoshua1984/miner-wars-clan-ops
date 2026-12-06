import re

with open('src/main.js', 'r') as f:
    text = f.read()

m = re.search(r'const DOM_SCANNER_SCRIPT = `([\s\S]*?)`;', text)
if m:
    script = m.group(1)
    lines = script.split('\n')
    for i, l in enumerate(lines):
        if 'bodyTxt' in l:
            print(f'Line {i+1}: {l}')
