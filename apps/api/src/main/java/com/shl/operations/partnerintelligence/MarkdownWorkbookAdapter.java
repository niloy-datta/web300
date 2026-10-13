package com.shl.operations.partnerintelligence;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Converts the cell-value Markdown export into an XLSX stream for the normal staged importer. */
final class MarkdownWorkbookAdapter
{
    private MarkdownWorkbookAdapter()
    {
    }

    static boolean isMarkdown(String fileName, byte[] content)
    {
        if (fileName == null || content == null) return false;
        String lower = fileName.toLowerCase(Locale.ROOT);
        boolean markdownExtension = lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".txt");
        return markdownExtension && new String(content, StandardCharsets.UTF_8).contains("Complete Excel Data");
    }

    static byte[] toWorkbook(byte[] markdown, String fileName) throws IOException
    {
        if (!isMarkdown(fileName, markdown)) return markdown;
        String text = new String(markdown, StandardCharsets.UTF_8);
        List<MarkdownSheet> sheets = parse(text);
        if (sheets.isEmpty()) throw new IOException("No Excel cell tables were found in the Markdown file.");

        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream())
        {
            Set<String> usedNames = new HashSet<>();
            for (MarkdownSheet source : sheets)
            {
                String combinedName = source.name() + " [" + source.workbookName() + "]";
                String name = uniqueSheetName(combinedName, usedNames);
                Sheet sheet = workbook.createSheet(name);
                boolean hasLinkTargets = !source.hyperlinks().isEmpty();
                for (MarkdownRow data : source.rows())
                {
                    if (data.excelRow() < 1 || data.excelRow() > 1_048_576) continue;
                    Row row = sheet.createRow(data.excelRow() - 1);
                    for (int c = 0; c < data.cells().size(); c++) row.createCell(c).setCellValue(data.cells().get(c));
                    if (hasLinkTargets && data.excelRow() == 1)
                        row.createCell(data.cells().size()).setCellValue("Source hyperlink targets");
                    List<String> targets = source.hyperlinks().get(data.excelRow());
                    if (targets != null)
                        row.createCell(data.cells().size()).setCellValue(String.join("; ", targets));
                }
            }
            workbook.write(out);
            return out.toByteArray();
        }
    }

    private static List<MarkdownSheet> parse(String text) throws IOException
    {
        List<MarkdownSheet> result = new ArrayList<>();
        String workbookTitle = "Workbook";
        String sheetTitle = null;
        List<String> headers = null;
        List<MarkdownRow> rows = null;
        Map<Integer, List<String>> hyperlinks = null;
        boolean readingLinks = false;

        for (String line : text.split("\\R"))
        {
            if (line.startsWith("# ") && line.toLowerCase(Locale.ROOT).contains(".xlsx"))
            {
                if (headers != null)
                {
                    result.add(new MarkdownSheet(workbookTitle, sheetTitle, headers, rows, hyperlinks == null ? Map.of() : hyperlinks));
                    headers = null;
                    rows = null;
                    hyperlinks = null;
                }
                workbookTitle = line.substring(2).split(" — ", 2)[0].replace(".xlsx", "").trim();
                continue;
            }
            if (line.startsWith("## Sheet: "))
            {
                if (headers != null) result.add(new MarkdownSheet(workbookTitle, sheetTitle, headers, rows, hyperlinks == null ? Map.of() : hyperlinks));
                sheetTitle = line.substring("## Sheet: ".length()).trim();
                headers = null;
                rows = null;
                hyperlinks = new HashMap<>();
                readingLinks = false;
                continue;
            }
            if (line.startsWith("### Distinct hyperlink destinations"))
            {
                readingLinks = true;
                continue;
            }
            if (line.startsWith("|") && line.endsWith("|"))
            {
                List<String> cells = splitTableRow(line);
                if (cells.isEmpty()) continue;
                if (readingLinks && cells.get(0).equalsIgnoreCase("Excel Cell")) continue;
                if (readingLinks && cells.get(0).matches("[A-Z]+\\d+"))
                {
                    java.util.regex.Matcher address = java.util.regex.Pattern.compile("([A-Z]+)(\\d+)").matcher(cells.get(0));
                    if (address.matches() && cells.size() >= 3)
                    {
                        int excelRow = Integer.parseInt(address.group(2));
                        hyperlinks.computeIfAbsent(excelRow, ignored -> new ArrayList<>())
                            .add(cells.get(0) + " → " + unescape(cells.get(2)));
                    }
                    continue;
                }
                if (cells.get(0).equalsIgnoreCase("Excel Row"))
                {
                    headers = cells.subList(1, cells.size());
                    rows = new ArrayList<>();
                    continue;
                }
                if (cells.get(0).matches("-+:?-*")) continue;
                if (headers != null && cells.get(0).matches("\\d+"))
                {
                    int excelRow = Integer.parseInt(cells.get(0));
                    List<String> values = new ArrayList<>(Collections.nCopies(headers.size(), ""));
                    for (int c = 1; c < cells.size() && c <= values.size(); c++) values.set(c - 1, unescape(cells.get(c)));
                    rows.add(new MarkdownRow(excelRow, values));
                }
            }
        }
        if (headers != null) result.add(new MarkdownSheet(workbookTitle, sheetTitle, headers, rows, hyperlinks == null ? Map.of() : hyperlinks));
        if (result.isEmpty()) throw new IOException("No Excel cell tables were found in the Markdown file.");
        return result;
    }

    private static List<String> splitTableRow(String line)
    {
        String body = line.substring(1, line.length() - 1);
        List<String> cells = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean escaped = false;
        for (int i = 0; i < body.length(); i++)
        {
            char ch = body.charAt(i);
            if (escaped)
            {
                cell.append(ch);
                escaped = false;
            }
            else if (ch == '\\') escaped = true;
            else if (ch == '|')
            { cells.add(cell.toString().trim()); cell.setLength(0); }
            else cell.append(ch);
        }
        cells.add(cell.toString().trim());
        return cells;
    }

    private static String unescape(String value)
    {
        return value.replace("<br>", "\n").replace("&amp;", "&");
    }

    private static String uniqueSheetName(String original, Set<String> used)
    {
        String base = (original == null || original.isBlank()) ? "Sheet" : original.replaceAll("[\\[\\]:*?/\\\\]", "_");
        base = base.substring(0, Math.min(31, base.length()));
        String candidate = base;
        int suffix = 2;
        while (!used.add(candidate.toLowerCase(Locale.ROOT)))
        {
            String tail = " (" + suffix++ + ")";
            candidate = base.substring(0, Math.min(base.length(), 31 - tail.length())) + tail;
        }
        return candidate;
    }

    private record MarkdownSheet(String workbookName, String name, List<String> headers, List<MarkdownRow> rows, Map<Integer, List<String>> hyperlinks)
    {
    }
    private record MarkdownRow(int excelRow, List<String> cells)
    {
    }
}
