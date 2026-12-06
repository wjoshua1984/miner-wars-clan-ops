import re

with open('src/main.js', 'r') as f:
    text = f.read()

m = re.search(r'const DOM_SCANNER_SCRIPT = `([\s\S]*?)`;', text)
script = m.group(1)

# Let's inspect variable declarations in script
var_declarations = {}
lines = script.split('\n')

for i, l in enumerate(lines):
    # Match const x =, let x =, var x =
    m_decl = re.findall(r'\b(const|let|var)\s+([a-zA-Z0-9_]+)\b', l)
    for kind, name in m_decl:
        if name not in var_declarations:
            var_declarations[name] = i + 1

# Now check where each variable is used before its declaration
for i, l in enumerate(lines):
    line_num = i + 1
    # Check all identifiers in line
    tokens = re.findall(r'\b[a-zA-Z_][a-zA-Z0-9_]*\b', l)
    for tok in tokens:
        if tok in var_declarations and tok not in ['i', 's', 'l', 'c', 'k', 'el', 'm']:
            decl_line = var_declarations[tok]
            if line_num < decl_line:
                print(f"TDZ VIOLATION: '{tok}' used on line {line_num} before declaration on line {decl_line}!")
                print(f"  Line {line_num}: {l.strip()}")
                print(f"  Line {decl_line}: {lines[decl_line-1].strip()}")
