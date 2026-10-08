package com.shl.operations.documents.commercial;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;
import org.springframework.stereotype.Component;

@Component
public class QuotationPdfRenderer
{
    private static final float PAGE_WIDTH = PDRectangle.A4.getWidth();
    private static final float PAGE_HEIGHT = PDRectangle.A4.getHeight();
    private static final float MARGIN_LEFT = 40f;
    private static final float MARGIN_RIGHT = 40f;
    private static final float CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
    private static final float MARGIN_BOTTOM = 60f;

    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final DecimalFormat MONEY_FMT = new DecimalFormat("#,##0.00");
    private static final DecimalFormat PRICE_FMT = new DecimalFormat("#,##0.0000");

    private final PDType1Font fontBold;
    private final PDType1Font fontRegular;
    private final PDType1Font fontOblique;

    public QuotationPdfRenderer()
    {
        this.fontBold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
        this.fontRegular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
        this.fontOblique = new PDType1Font(Standard14Fonts.FontName.HELVETICA_OBLIQUE);
    }

    public byte[] render(QuotationDocumentData data) throws IOException
    {
        try (PDDocument doc = new PDDocument())
        {
            List<PDPage> pages = new ArrayList<>();
            PDPage currentPage = new PDPage(PDRectangle.A4);
            doc.addPage(currentPage);
            pages.add(currentPage);

            PDPageContentStream cs = new PDPageContentStream(doc, currentPage);
            float y = PAGE_HEIGHT - 40f;


            y = drawHeader(cs, data, y);
            y = drawCustomerAndMetaBlock(cs, data, y);


            y = drawTableHeader(cs, y);


            for (QuotationLineData item : data.items())
            {
                if (y < MARGIN_BOTTOM + 80f)
                {

                    cs.close();
                    currentPage = new PDPage(PDRectangle.A4);
                    doc.addPage(currentPage);
                    pages.add(currentPage);
                    cs = new PDPageContentStream(doc, currentPage);
                    y = PAGE_HEIGHT - 40f;
                    y = drawContinuationHeader(cs, data, y);
                    y = drawTableHeader(cs, y);
                }
                y = drawTableRow(cs, item, data.currency(), y);
            }


            if (y < MARGIN_BOTTOM + 100f)
            {
                cs.close();
                currentPage = new PDPage(PDRectangle.A4);
                doc.addPage(currentPage);
                pages.add(currentPage);
                cs = new PDPageContentStream(doc, currentPage);
                y = PAGE_HEIGHT - 40f;
                y = drawContinuationHeader(cs, data, y);
            }
            y = drawTotalsAndTerms(cs, data, y);

            cs.close();


            int totalPages = pages.size();
            for (int i = 0; i < totalPages; i++)
            {
                PDPage p = pages.get(i);
                try (PDPageContentStream footerCs = new PDPageContentStream(
                    doc, p, PDPageContentStream.AppendMode.APPEND, true, true))
                {
                    if (data.isWatermarked() && data.watermarkText() != null)
                    {
                        drawWatermark(footerCs, data.watermarkText());
                    }
                    drawFooter(footerCs, data, i + 1, totalPages);
                }
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        }
    }

    private float drawHeader(PDPageContentStream cs, QuotationDocumentData data, float y) throws IOException
    {
        DocumentIssuerProfile issuer = data.issuer();


        cs.setNonStrokingColor(new java.awt.Color(18, 38, 58));
        cs.addRect(MARGIN_LEFT, y - 4f, CONTENT_WIDTH, 4f);
        cs.fill();
        y -= 20f;


        cs.setNonStrokingColor(new java.awt.Color(20, 25, 35));
        cs.setFont(fontBold, 16f);
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT, y);
        cs.showText(sanitize(issuer.legalName()));
        cs.endText();


        String title = sanitize(data.documentType());
        cs.setFont(fontBold, 18f);
        cs.setNonStrokingColor(new java.awt.Color(18, 38, 58));
        float titleWidth = fontBold.getStringWidth(title) / 1000f * 18f;
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + CONTENT_WIDTH - titleWidth, y);
        cs.showText(title);
        cs.endText();
        y -= 14f;


        cs.setFont(fontRegular, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(80, 85, 95));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT, y);
        cs.showText(sanitize(issuer.divisionName() + " • " + issuer.addressLine1()));
        cs.endText();


        String contactInfo = sanitize(issuer.email() + " • " + issuer.phone());
        float contactWidth = fontRegular.getStringWidth(contactInfo) / 1000f * 8.5f;
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + CONTENT_WIDTH - contactWidth, y);
        cs.showText(contactInfo);
        cs.endText();
        y -= 18f;


        cs.setStrokingColor(new java.awt.Color(210, 215, 225));
        cs.setLineWidth(0.75f);
        cs.moveTo(MARGIN_LEFT, y);
        cs.lineTo(MARGIN_LEFT + CONTENT_WIDTH, y);
        cs.stroke();
        y -= 14f;

        return y;
    }

    private float drawContinuationHeader(PDPageContentStream cs, QuotationDocumentData data, float y) throws IOException
    {
        cs.setFont(fontBold, 9f);
        cs.setNonStrokingColor(new java.awt.Color(80, 85, 95));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT, y);
        cs.showText(sanitize(data.issuer().legalName() + " — " + data.quoteReference() + " (Continued)"));
        cs.endText();

        y -= 8f;
        cs.setStrokingColor(new java.awt.Color(210, 215, 225));
        cs.setLineWidth(0.5f);
        cs.moveTo(MARGIN_LEFT, y);
        cs.lineTo(MARGIN_LEFT + CONTENT_WIDTH, y);
        cs.stroke();
        y -= 14f;
        return y;
    }

    private float drawCustomerAndMetaBlock(PDPageContentStream cs, QuotationDocumentData data, float y) throws IOException
    {
        float blockTop = y;
        float halfWidth = CONTENT_WIDTH / 2f;


        cs.setFont(fontBold, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(100, 105, 115));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT, y);
        cs.showText("PREPARED FOR / CLIENT DETAILS:");
        cs.endText();
        y -= 12f;

        cs.setFont(fontBold, 11f);
        cs.setNonStrokingColor(new java.awt.Color(20, 25, 35));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT, y);
        cs.showText(sanitize(data.customerName()));
        cs.endText();
        y -= 12f;

        cs.setFont(fontRegular, 9f);
        cs.setNonStrokingColor(new java.awt.Color(60, 65, 75));
        if (data.customerCountry() != null && !data.customerCountry().isBlank())
        {
            cs.beginText();
            cs.newLineAtOffset(MARGIN_LEFT, y);
            cs.showText(sanitize("Country/Region: " + data.customerCountry()));
            cs.endText();
            y -= 11f;
        }

        if (data.customerEmail() != null && !data.customerEmail().isBlank())
        {
            cs.beginText();
            cs.newLineAtOffset(MARGIN_LEFT, y);
            cs.showText(sanitize("Contact: " + data.customerEmail()));
            cs.endText();
            y -= 11f;
        }

        float leftBottom = y;


        float rightX = MARGIN_LEFT + halfWidth + 10f;
        float rightY = blockTop;

        cs.setFont(fontBold, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(100, 105, 115));
        cs.beginText();
        cs.newLineAtOffset(rightX, rightY);
        cs.showText("COMMERCIAL REFERENCE & TERMS:");
        cs.endText();
        rightY -= 12f;

        rightY = drawMetaLine(cs, rightX, rightY, "Quotation Ref:", data.quoteReference());
        rightY = drawMetaLine(cs, rightX, rightY, "RFQ Inquiry Ref:", data.rfqReference());
        rightY = drawMetaLine(cs, rightX, rightY, "Version / Status:", "v" + data.version() + " (" + data.status() + ")");
        rightY = drawMetaLine(cs, rightX, rightY, "Date of Issue:", data.issueDate() != null ? data.issueDate().format(DATE_FMT) : "N/A");
        String validStr = data.validUntil() != null ? data.validUntil().format(DATE_FMT) : "30 Days from Issue";
        rightY = drawMetaLine(cs, rightX, rightY, "Validity Period:", validStr);

        float bottomY = Math.min(leftBottom, rightY) - 12f;


        cs.setStrokingColor(new java.awt.Color(230, 235, 240));
        cs.setLineWidth(0.5f);
        cs.moveTo(MARGIN_LEFT, bottomY);
        cs.lineTo(MARGIN_LEFT + CONTENT_WIDTH, bottomY);
        cs.stroke();

        return bottomY - 14f;
    }

    private float drawMetaLine(PDPageContentStream cs, float x, float y, String label, String value) throws IOException
    {
        cs.setFont(fontBold, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(70, 75, 85));
        cs.beginText();
        cs.newLineAtOffset(x, y);
        cs.showText(label);
        cs.endText();

        cs.setFont(fontRegular, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(20, 25, 35));
        cs.beginText();
        cs.newLineAtOffset(x + 95f, y);
        cs.showText(sanitize(value));
        cs.endText();

        return y - 11f;
    }

    private float drawTableHeader(PDPageContentStream cs, float y) throws IOException
    {
        float h = 18f;

        cs.setNonStrokingColor(new java.awt.Color(240, 244, 248));
        cs.addRect(MARGIN_LEFT, y - 4f, CONTENT_WIDTH, h);
        cs.fill();

        cs.setStrokingColor(new java.awt.Color(200, 205, 215));
        cs.setLineWidth(0.75f);
        cs.addRect(MARGIN_LEFT, y - 4f, CONTENT_WIDTH, h);
        cs.stroke();

        cs.setFont(fontBold, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(30, 40, 55));


        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 6f, y + 2f);
        cs.showText("#");
        cs.endText();

        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 28f, y + 2f);
        cs.showText("PRODUCT DESCRIPTION");
        cs.endText();

        drawRightText(cs, fontBold, 8.5f, "QTY", MARGIN_LEFT + 25f + 220f + 60f - 6f, y + 2f);
        drawCenterText(cs, fontBold, 8.5f, "UNIT", MARGIN_LEFT + 25f + 220f + 60f + (45f / 2f), y + 2f);
        drawRightText(cs, fontBold, 8.5f, "UNIT PRICE", MARGIN_LEFT + 25f + 220f + 60f + 45f + 80f - 6f, y + 2f);
        drawRightText(cs, fontBold, 8.5f, "TOTAL AMOUNT", MARGIN_LEFT + CONTENT_WIDTH - 6f, y + 2f);

        return y - 18f;
    }

    private float drawTableRow(PDPageContentStream cs, QuotationLineData item, String currency, float y) throws IOException
    {
        float rowHeight = item.specifications() != null && !item.specifications().isBlank() ? 26f : 16f;


        cs.setStrokingColor(new java.awt.Color(235, 238, 243));
        cs.setLineWidth(0.5f);
        cs.moveTo(MARGIN_LEFT, y - 4f);
        cs.lineTo(MARGIN_LEFT + CONTENT_WIDTH, y - 4f);
        cs.stroke();


        cs.setFont(fontRegular, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(60, 65, 75));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 6f, y + 2f);
        cs.showText(String.valueOf(item.lineNumber()));
        cs.endText();


        cs.setFont(fontBold, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(20, 25, 35));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 28f, y + 2f);
        cs.showText(sanitize(truncate(item.productName(), 40)));
        cs.endText();

        if (item.specifications() != null && !item.specifications().isBlank())
        {
            cs.setFont(fontOblique, 7.5f);
            cs.setNonStrokingColor(new java.awt.Color(100, 105, 115));
            cs.beginText();
            cs.newLineAtOffset(MARGIN_LEFT + 28f, y - 8f);
            cs.showText(sanitize(truncate(item.specifications(), 55)));
            cs.endText();
        }


        cs.setFont(fontRegular, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(30, 35, 45));
        drawRightText(cs, fontRegular, 8.5f, MONEY_FMT.format(item.quantity()), MARGIN_LEFT + 25f + 220f + 60f - 6f, y + 2f);


        drawCenterText(cs, fontRegular, 8.5f, sanitize(item.unit()), MARGIN_LEFT + 25f + 220f + 60f + (45f / 2f), y + 2f);


        drawRightText(cs, fontRegular, 8.5f, PRICE_FMT.format(item.unitPrice()), MARGIN_LEFT + 25f + 220f + 60f + 45f + 80f - 6f, y + 2f);


        cs.setFont(fontBold, 8.5f);
        drawRightText(cs, fontBold, 8.5f, MONEY_FMT.format(item.lineTotal()), MARGIN_LEFT + CONTENT_WIDTH - 6f, y + 2f);

        return y - rowHeight;
    }

    private float drawTotalsAndTerms(PDPageContentStream cs, QuotationDocumentData data, float y) throws IOException
    {
        y -= 6f;


        float boxWidth = 200f;
        float boxX = MARGIN_LEFT + CONTENT_WIDTH - boxWidth;
        float boxH = 34f;

        cs.setNonStrokingColor(new java.awt.Color(245, 248, 252));
        cs.addRect(boxX, y - boxH + 10f, boxWidth, boxH);
        cs.fill();

        cs.setStrokingColor(new java.awt.Color(18, 38, 58));
        cs.setLineWidth(1f);
        cs.addRect(boxX, y - boxH + 10f, boxWidth, boxH);
        cs.stroke();

        cs.setFont(fontBold, 8.5f);
        cs.setNonStrokingColor(new java.awt.Color(70, 75, 85));
        cs.beginText();
        cs.newLineAtOffset(boxX + 10f, y - 6f);
        cs.showText("TOTAL AMOUNT (" + sanitize(data.currency()) + "):");
        cs.endText();

        String totalStr = MONEY_FMT.format(data.grandTotal()) + " " + sanitize(data.currency());
        cs.setFont(fontBold, 13f);
        cs.setNonStrokingColor(new java.awt.Color(18, 38, 58));
        float totalWidth = fontBold.getStringWidth(totalStr) / 1000f * 13f;
        cs.beginText();
        cs.newLineAtOffset(boxX + boxWidth - totalWidth - 10f, y - 7f);
        cs.showText(totalStr);
        cs.endText();

        y -= (boxH + 14f);


        cs.setNonStrokingColor(new java.awt.Color(248, 249, 251));
        cs.addRect(MARGIN_LEFT, y - 48f, CONTENT_WIDTH, 54f);
        cs.fill();

        cs.setStrokingColor(new java.awt.Color(220, 225, 235));
        cs.setLineWidth(0.5f);
        cs.addRect(MARGIN_LEFT, y - 48f, CONTENT_WIDTH, 54f);
        cs.stroke();

        cs.setFont(fontBold, 8f);
        cs.setNonStrokingColor(new java.awt.Color(40, 50, 65));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 8f, y - 4f);
        cs.showText("COMMERCIAL CONDITIONS & LEGAL NOTICE:");
        cs.endText();

        cs.setFont(fontRegular, 7.5f);
        cs.setNonStrokingColor(new java.awt.Color(70, 75, 85));

        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 8f, y - 16f);
        cs.showText("• Delivery Terms: " + sanitize(data.issuer().defaultIncoterms()));
        cs.endText();

        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 8f, y - 26f);
        cs.showText("• Payment Policy: " + sanitize(data.issuer().standardPaymentTerms()));
        cs.endText();

        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + 8f, y - 36f);
        cs.showText("• " + sanitize(truncate(data.legalNotice(), 110)));
        cs.endText();

        return y - 60f;
    }

    private void drawWatermark(PDPageContentStream cs, String watermarkText) throws IOException
    {
        String text = sanitize(watermarkText);
        float textWidth = fontBold.getStringWidth(text) / 1000f * 42f;


        cs.saveGraphicsState();
        PDExtendedGraphicsState gs = new PDExtendedGraphicsState();
        gs.setNonStrokingAlphaConstant(0.12f);
        cs.setGraphicsStateParameters(gs);
        cs.setFont(fontBold, 42f);
        cs.setNonStrokingColor(Color.RED);
        cs.transform(Matrix.getRotateInstance(Math.toRadians(45), PAGE_WIDTH / 2f, PAGE_HEIGHT / 2f));
        cs.beginText();
        cs.newLineAtOffset(-textWidth / 2f, 0f);
        cs.showText(text);
        cs.endText();
        cs.restoreGraphicsState();


        cs.beginText();
        cs.setFont(fontBold, 9f);
        cs.setNonStrokingColor(Color.RED);
        cs.newLineAtOffset(40f, PAGE_HEIGHT - 24f);
        cs.showText(text);
        cs.endText();
    }

    private void drawFooter(PDPageContentStream cs, QuotationDocumentData data, int pageNumber, int totalPages) throws IOException
    {
        float y = 30f;

        cs.setStrokingColor(new java.awt.Color(215, 220, 230));
        cs.setLineWidth(0.5f);
        cs.moveTo(MARGIN_LEFT, y + 10f);
        cs.lineTo(MARGIN_LEFT + CONTENT_WIDTH, y + 10f);
        cs.stroke();

        cs.setFont(fontRegular, 7.5f);
        cs.setNonStrokingColor(new java.awt.Color(110, 115, 125));
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT, y);
        cs.showText(sanitize(data.issuer().issuingEntityStatement()));
        cs.endText();

        String pageStr = "Page " + pageNumber + " of " + totalPages;
        float pageStrWidth = fontRegular.getStringWidth(pageStr) / 1000f * 7.5f;
        cs.beginText();
        cs.newLineAtOffset(MARGIN_LEFT + CONTENT_WIDTH - pageStrWidth, y);
        cs.showText(pageStr);
        cs.endText();
    }

    private void drawRightText(PDPageContentStream cs, PDType1Font font, float size, String text, float rightX, float y) throws IOException
    {
        String s = sanitize(text);
        float w = font.getStringWidth(s) / 1000f * size;
        cs.beginText();
        cs.newLineAtOffset(rightX - w, y);
        cs.showText(s);
        cs.endText();
    }

    private void drawCenterText(PDPageContentStream cs, PDType1Font font, float size, String text, float centerX, float y) throws IOException
    {
        String s = sanitize(text);
        float w = font.getStringWidth(s) / 1000f * size;
        cs.beginText();
        cs.newLineAtOffset(centerX - (w / 2f), y);
        cs.showText(s);
        cs.endText();
    }

    private static String sanitize(String input)
    {
        if (input == null)
        {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (char c : input.toCharArray())
        {
            if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255))
            {
                sb.append(c);
            }
            else if (c == '•')
            {
                sb.append("-");
            }
            else if (c == '\n' || c == '\r' || c == '\t')
            {
                sb.append(' ');
            }
            else
            {
                sb.append(' ');
            }
        }
        return sb.toString();
    }

    private static String truncate(String text, int maxLength)
    {
        if (text == null)
        {
            return "";
        }
        if (text.length() <= maxLength)
        {
            return text;
        }
        return text.substring(0, maxLength - 3) + "...";
    }
}
