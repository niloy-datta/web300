package com.shl.operations.partnerintelligence;

import org.apache.poi.openxml4j.opc.OPCPackage;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.util.CellAddress;
import org.apache.poi.ss.util.CellReference;
import org.apache.poi.xssf.eventusermodel.ReadOnlySharedStringsTable;
import org.apache.poi.xssf.eventusermodel.XSSFReader;
import org.apache.poi.xssf.eventusermodel.XSSFSheetXMLHandler;
import org.apache.poi.xssf.model.StylesTable;
import org.xml.sax.InputSource;
import org.xml.sax.XMLReader;

import javax.xml.parsers.SAXParserFactory;
import java.io.InputStream;
import java.util.*;

/**
 * Memory-efficient streaming reader for large XLSX workbooks using Apache POI SAX events.
 * Capable of parsing 40,000+ rows across multiple worksheets with bounded memory.
 */
public class ExcelStreamingReader
{
    @FunctionalInterface
    public interface RowConsumer
    {
        void accept(String sheetName, int rowNumber, List<String> cells);
    }

    public void streamXlsx(InputStream inputStream, RowConsumer consumer) throws Exception
    {
        try (OPCPackage pkg = OPCPackage.open(inputStream))
        {
            ReadOnlySharedStringsTable strings = new ReadOnlySharedStringsTable(pkg);
            XSSFReader reader = new XSSFReader(pkg);
            StylesTable styles = reader.getStylesTable();
            XSSFReader.SheetIterator iter = (XSSFReader.SheetIterator) reader.getSheetsData();

            SAXParserFactory saxFactory = SAXParserFactory.newInstance();
            saxFactory.setNamespaceAware(true);
            // Disable DTD / external entities for security
            saxFactory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);

            while (iter.hasNext())
            {
                try (InputStream sheetStream = iter.next())
                {
                    String sheetName = iter.getSheetName();
                    XMLReader sheetParser = saxFactory.newSAXParser().getXMLReader();

                    SheetHandler sheetHandler = new SheetHandler(sheetName, consumer);
                    DataFormatter formatter = new DataFormatter();
                    sheetParser.setContentHandler(new XSSFSheetXMLHandler(styles, strings, sheetHandler, formatter, false));

                    sheetParser.parse(new InputSource(sheetStream));
                }
            }
        }
    }

    private static class SheetHandler implements XSSFSheetXMLHandler.SheetContentsHandler
    {
        private final String sheetName;
        private final RowConsumer consumer;
        private final List<String> currentRow = new ArrayList<>();
        private int currentRowNum = 0;
        private int currentCol = -1;

        public SheetHandler(String sheetName, RowConsumer consumer)
        {
            this.sheetName = sheetName;
            this.consumer = consumer;
        }

        @Override
        public void startRow(int rowNum)
        {
            currentRow.clear();
            currentRowNum = rowNum + 1;
            currentCol = -1;
        }

        @Override
        public void endRow(int rowNum)
        {
            if (currentRow.stream().anyMatch(c -> c != null && !c.trim().isEmpty()))
            {
                consumer.accept(sheetName, currentRowNum, new ArrayList<>(currentRow));
            }
        }

        @Override
        public void cell(String cellReference, String formattedValue, org.apache.poi.xssf.usermodel.XSSFComment comment)
        {
            int thisCol = (cellReference == null) ? (currentCol + 1) : new CellReference(cellReference).getCol();


            while (currentCol < thisCol - 1)
            {
                currentRow.add("");
                currentCol++;
            }

            currentRow.add(formattedValue != null ? formattedValue.trim() : "");
            currentCol = thisCol;
        }

        @Override
        public void headerFooter(String text, boolean isHeader, String tagName)
        {

        }
    }
}
