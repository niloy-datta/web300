#!/usr/bin/env python3
"""
Format Java source files so that every opening brace '{' is placed on a new line (Allman / BSD style).
Protects string literals, text blocks, character literals, comments, and array initializers.
"""

import sys
import os
import glob
import re

def mask_code(line, in_block_comment, in_text_block):
    """
    Masks out string literals, char literals, and comments, returning (masked_line, in_block_comment, in_text_block).
    Characters inside strings/comments are replaced with placeholders so braces inside them are ignored.
    """
    masked = list(line)
    n = len(line)
    i = 0
    while i < n:
        if in_text_block:
            if i + 2 < n and line[i:i+3] == '"""':
                in_text_block = False
                i += 3
            else:
                masked[i] = "_"
                i += 1
        elif in_block_comment:
            if i + 1 < n and line[i:i+2] == "*/":
                in_block_comment = False
                i += 2
            else:
                masked[i] = " "
                i += 1
        else:
            if i + 2 < n and line[i:i+3] == '"""':
                in_text_block = True
                i += 3
            elif i + 1 < n and line[i:i+2] == "//":
                for j in range(i, n):
                    if line[j] not in "\r\n":
                        masked[j] = " "
                break
            elif i + 1 < n and line[i:i+2] == "/*":
                in_block_comment = True
                i += 2
            elif line[i] == '"':
                masked[i] = '"'
                i += 1
                while i < n and line[i] not in "\r\n":
                    if line[i] == "\\":
                        masked[i] = "_"
                        if i + 1 < n:
                            masked[i+1] = "_"
                        i += 2
                    elif line[i] == '"':
                        i += 1
                        break
                    else:
                        masked[i] = "_"
                        i += 1
            elif line[i] == "'":
                masked[i] = "'"
                i += 1
                while i < n and line[i] not in "\r\n":
                    if line[i] == "\\":
                        masked[i] = "_"
                        if i + 1 < n:
                            masked[i+1] = "_"
                        i += 2
                    elif line[i] == "'":
                        i += 1
                        break
                    else:
                        masked[i] = "_"
                        i += 1
            else:
                i += 1
    return "".join(masked), in_block_comment, in_text_block

def format_java_content(content):
    lines = content.splitlines()
    new_lines = []

    in_block_comment = False
    in_text_block = False
    paren_stack = []

    for line in lines:
        stripped = line.strip()


        if not stripped:
            new_lines.append(line)
            continue

        masked, in_block_comment, in_text_block = mask_code(line, in_block_comment, in_text_block)
        masked_stripped = masked.strip()


        if in_text_block or in_block_comment:
            new_lines.append(line)
            continue


        if not masked_stripped:
            new_lines.append(line)
            continue

        indent = line[:len(line) - len(line.lstrip())]


        cur_opener_indent = indent
        for ch in masked:
            if ch == "(":
                paren_stack.append(indent)
            elif ch == ")":
                if paren_stack:
                    cur_opener_indent = paren_stack.pop()


        if masked_stripped == "{":
            new_lines.append(line)
            continue


        m_catch_brace = re.match(r"^(\s*)\}\s*(catch\s*\(.*?\)|else\s+if\s*\(.*?\)|else|finally)\s*\{\s*$", masked)
        if m_catch_brace:

            ind = m_catch_brace.group(1)


            clause = line[m_catch_brace.start(2):m_catch_brace.end(2)]
            new_lines.append(f"{ind}}}")
            new_lines.append(f"{ind}{clause}")
            new_lines.append(f"{ind}{{")
            continue


        m_catch_no_brace = re.match(r"^(\s*)\}\s*(catch\s*\(.*?\)|else\s+if\s*\(.*?\)|else|finally)\s*$", masked)
        if m_catch_no_brace:
            ind = m_catch_no_brace.group(1)
            clause = line[m_catch_no_brace.start(2):m_catch_no_brace.end(2)]
            new_lines.append(f"{ind}}}")
            new_lines.append(f"{ind}{clause}")
            continue


        m_empty = re.match(r"^(.*?)\s*\{\s*\}\s*$", masked)
        if m_empty:
            prefix_masked = m_empty.group(1)
            if not any(k in prefix_masked for k in ["new ", "[]", "= ", "return "]):
                idx = line.rfind("{")
                header = line[:idx].rstrip()
                new_lines.append(header)
                new_lines.append(f"{indent}{{")
                new_lines.append(f"{indent}}}")
                continue


        m_inline = re.match(r"^(.*?\))\s*\{\s*(.+?)\s*\}\s*$", masked)

        inline_body = line[line.find("{") + 1:line.rfind("}")] if m_inline else ""
        if m_inline and not any(k in m_inline.group(1) for k in ["new ", "[]", "= "]) \
                and not any(k in inline_body for k in ['"', "'", "for", "{", "}", "//", "/*"]):
            open_idx = line.find("{")
            close_idx = line.rfind("}")
            header = line[:open_idx].rstrip()
            body = line[open_idx+1:close_idx].strip()
            new_lines.append(header)
            new_lines.append(f"{indent}{{")
            stmts = [s.strip() for s in body.split(";") if s.strip()]
            for stmt in stmts:
                new_lines.append(f"{indent}    {stmt};")
            new_lines.append(f"{indent}}}")
            continue


        if masked_stripped.endswith("{"):
            brace_pos = masked.rfind("{")
            before_masked = masked[:brace_pos].rstrip()


            if re.search(r"(new\s+\w+(\[\])+\s*$|=\s*$|,\s*$)", before_masked):
                new_lines.append(line)
                continue


            before_real = line[:brace_pos].rstrip()
            new_lines.append(before_real)

            target_indent = cur_opener_indent if before_real.endswith(")") else indent
            new_lines.append(f"{target_indent}{{")
            continue

        new_lines.append(line)

    return "\n".join(new_lines) + ("\n" if content.endswith("\n") else "")

def format_file(filepath):
    with open(filepath, "r", encoding="utf-8", errors="ignore") as fp:
        original = fp.read()
    formatted = format_java_content(original)
    if formatted != original:
        with open(filepath, "w", encoding="utf-8", newline="\n") as fp:
            fp.write(formatted)
        return True
    return False

def main():
    target_dir = sys.argv[1] if len(sys.argv) > 1 else "apps/api/src"
    if not os.path.isabs(target_dir):

        pass
    print(f"Scanning Java files in: {target_dir}")
    files = glob.glob(os.path.join(target_dir, "**", "*.java"), recursive=True)
    changed = 0
    for f in files:
        if format_file(f):
            changed += 1
            print(f"Formatted: {f}")
    print(f"Done! Formatted {changed} of {len(files)} files.")

if __name__ == "__main__":
    main()
