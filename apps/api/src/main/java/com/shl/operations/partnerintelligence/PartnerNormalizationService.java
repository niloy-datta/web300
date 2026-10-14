package com.shl.operations.partnerintelligence;

import org.springframework.stereotype.Service;

import java.util.*;
import java.util.regex.Pattern;

/**
 * Enterprise data quality, cleaning, and normalization service for partner intelligence records.
 */
@Service
public class PartnerNormalizationService
{
    private static final Pattern EMAIL_SPLIT_REGEX = Pattern.compile("[,;\\s/|]+");
    private static final Pattern EMAIL_VALID_REGEX = Pattern.compile("^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$");
    private static final Pattern PHONE_CLEAN_REGEX = Pattern.compile("[^0-9+()\\-\\s.extEXT]");

    private static final Set<String> PLACEHOLDERS = Set.of(
        "n/a", "na", "null", "none", "unknown", "tba", "tbd", "nil", "-", "--", "?", "not available",
        "no email", "no phone", "no contact", "pending", "none@none.com", "test@test.com"
    );

    private static final Map<String, String[]> COUNTRY_MAP = new HashMap<>();

    static
    {
        // code -> [code, English Name, Region]
        mapCountry("CN", "China", "Asia", "prc", "people's republic of china", "china", "cn");
        mapCountry("US", "United States", "North America", "usa", "united states of america", "united states", "u.s.a.", "us");
        mapCountry("DE", "Germany", "Europe", "deutschland", "germany", "de");
        mapCountry("BD", "Bangladesh", "Asia", "bangladesh", "bd");
        mapCountry("IN", "India", "Asia", "india", "in", "bharat");
        mapCountry("AE", "United Arab Emirates", "Middle East", "uae", "united arab emirates", "dubai", "abu dhabi", "ae");
        mapCountry("SG", "Singapore", "Asia", "singapore", "sg");
        mapCountry("GB", "United Kingdom", "Europe", "uk", "united kingdom", "great britain", "england", "gb");
        mapCountry("AU", "Australia", "Oceania", "australia", "au");
        mapCountry("CA", "Canada", "North America", "canada", "ca");
        mapCountry("BR", "Brazil", "Latin America", "brazil", "brasil", "br");
        mapCountry("MX", "Mexico", "Latin America", "mexico", "mx");
        mapCountry("CL", "Chile", "Latin America", "chile", "cl");
        mapCountry("CO", "Colombia", "Latin America", "colombia", "co");
        mapCountry("AR", "Argentina", "Latin America", "argentina", "ar");
        mapCountry("PE", "Peru", "Latin America", "peru", "pe");
        mapCountry("PA", "Panama", "Latin America", "panama", "pa");
        mapCountry("JP", "Japan", "Asia", "japan", "nippon", "jp");
        mapCountry("KR", "South Korea", "Asia", "korea", "south korea", "kr");
        mapCountry("VN", "Vietnam", "Asia", "vietnam", "viet nam", "vn");
        mapCountry("TH", "Thailand", "Asia", "thailand", "th");
        mapCountry("MY", "Malaysia", "Asia", "malaysia", "my");
        mapCountry("ID", "Indonesia", "Asia", "indonesia", "id");
        mapCountry("TR", "Turkey", "Middle East", "turkey", "turkiye", "tr");
        mapCountry("SA", "Saudi Arabia", "Middle East", "saudi arabia", "ksa", "sa");
        mapCountry("EG", "Egypt", "Middle East", "egypt", "eg");
        mapCountry("ZA", "South Africa", "Africa", "south africa", "za");
        mapCountry("NL", "Netherlands", "Europe", "netherlands", "holland", "nl");
        mapCountry("BE", "Belgium", "Europe", "belgium", "be");
        mapCountry("FR", "France", "Europe", "france", "fr");
        mapCountry("IT", "Italy", "Europe", "italy", "italia", "it");
        mapCountry("ES", "Spain", "Europe", "spain", "espana", "es");
    }

    private static void mapCountry(String code, String name, String region, String... aliases)
    {
        for (String alias : aliases)
        {
            COUNTRY_MAP.put(alias.toLowerCase(Locale.ROOT), new String[]{code, name, region});
        }
        COUNTRY_MAP.put(code.toLowerCase(Locale.ROOT), new String[]{code, name, region});
        COUNTRY_MAP.put(name.toLowerCase(Locale.ROOT), new String[]{code, name, region});
    }

    public record NormalizedCountry(String code, String name, String region)
    {
    }

    public NormalizedCountry normalizeCountry(String rawCountry, String rawCity, String sheetName)
    {
        if (rawCountry != null && !rawCountry.trim().isEmpty())
        {
            String key = rawCountry.trim().toLowerCase(Locale.ROOT);
            if (COUNTRY_MAP.containsKey(key))
            {
                String[] v = COUNTRY_MAP.get(key);
                return new NormalizedCountry(v[0], v[1], v[2]);
            }
        }


        if (rawCity != null && !rawCity.trim().isEmpty())
        {
            String city = rawCity.trim().toLowerCase(Locale.ROOT);
            if (city.contains("shanghai") || city.contains("shenzhen") || city.contains("ningbo") || city.contains("guangzhou") || city.contains("qingdao") || city.contains("tianjin") || city.contains("xiamen") || city.contains("dalian"))
            {
                return new NormalizedCountry("CN", "China", "Asia");
            }
            if (city.contains("dhaka") || city.contains("chittagong") || city.contains("chattogram"))
            {
                return new NormalizedCountry("BD", "Bangladesh", "Asia");
            }
            if (city.contains("dubai") || city.contains("abu dhabi"))
            {
                return new NormalizedCountry("AE", "United Arab Emirates", "Middle East");
            }
            if (city.contains("hamburg") || city.contains("bremen") || city.contains("frankfurt"))
            {
                return new NormalizedCountry("DE", "Germany", "Europe");
            }
            if (city.contains("mumbai") || city.contains("delhi") || city.contains("chennai"))
            {
                return new NormalizedCountry("IN", "India", "Asia");
            }
        }

        // Infer region from sheet name if country not found
        String sheetLower = sheetName == null ? "" : sheetName.toLowerCase(Locale.ROOT);
        for (Map.Entry<String, String[]> country : COUNTRY_MAP.entrySet())
        {
            if (sheetLower.equals(country.getKey()) || sheetLower.startsWith(country.getKey() + " ["))
            {
                String[] value = country.getValue();
                return new NormalizedCountry(value[0], value[1], value[2]);
            }
        }
        String region = "Global";
        if (sheetLower.contains("asia") || sheetLower.contains("china")) region = "Asia";
        else if (sheetLower.contains("europe")) region = "Europe";
        else if (sheetLower.contains("middle east") || sheetLower.contains("me")) region = "Middle East";
        else if (sheetLower.contains("latin") || sheetLower.contains("latam")) region = "Latin America";
        else if (sheetLower.contains("usa") || sheetLower.contains("america") || sheetLower.contains("canada")) region = "North America";
        else if (sheetLower.contains("australia")) region = "Oceania";

        String cleanCountry = isPlaceholder(rawCountry) ? null : rawCountry;
        return new NormalizedCountry(null, cleanCountry, region);
    }

    public String normalizeCompanyName(String rawName)
    {
        if (rawName == null) return "";
        String s = rawName.trim().toLowerCase(Locale.ROOT);

        s = s.replaceAll("(?i)\\b(co\\.,?\\s*ltd\\.?|co\\s+ltd|ltd\\.?|limited|llc|inc\\.?|corp\\.?|corporation|gmbh|s\\.a\\.|s\\.r\\.l\\.|bv|pvt\\.?\\s*ltd\\.?)\\b", "");
        s = s.replaceAll("(?i)\\b(logistics|freight|forwarding|transport|shipping|express|global|international)\\b", "");
        s = s.replaceAll("[^a-z0-9\\u4e00-\\u9fa5]", " ");
        s = s.replaceAll("\\s+", " ").trim();
        return s.isEmpty() ? rawName.trim().toLowerCase(Locale.ROOT) : s;
    }

    public List<String> extractEmails(String rawEmailField)
    {
        if (isPlaceholder(rawEmailField)) return List.of();
        String[] tokens = EMAIL_SPLIT_REGEX.split(rawEmailField);
        List<String> validEmails = new ArrayList<>();

        for (String t : tokens)
        {
            if (t == null) continue;
            String clean = t.trim().toLowerCase(Locale.ROOT);
            if (clean.endsWith(".") || clean.endsWith(",")) clean = clean.substring(0, clean.length() - 1);
            if (EMAIL_VALID_REGEX.matcher(clean).matches() && !isPlaceholder(clean))
            {
                if (!validEmails.contains(clean))
                {
                    validEmails.add(clean);
                }
            }
        }
        return validEmails;
    }

    public String cleanPhone(String rawPhone)
    {
        if (isPlaceholder(rawPhone)) return null;
        String s = PHONE_CLEAN_REGEX.matcher(rawPhone).replaceAll("").trim();

        s = s.replaceFirst("^[^0-9+(]+", "").trim();
        s = s.replaceAll("\\s+", " ");
        return s.isEmpty() ? null : s;
    }

    public boolean isPlaceholder(String val)
    {
        if (val == null) return true;
        String s = val.trim().toLowerCase(Locale.ROOT);
        return s.isEmpty() || PLACEHOLDERS.contains(s);
    }

    public String cleanText(String text)
    {
        if (isPlaceholder(text)) return null;
        return text.trim();
    }
}
