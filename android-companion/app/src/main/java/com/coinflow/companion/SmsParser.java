package com.coinflow.companion;

import java.math.BigDecimal;
import java.time.*;
import java.time.format.*;
import java.time.temporal.ChronoField;
import java.util.Locale;
import java.util.regex.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;

/** Pure, deterministic parser: never accepts arbitrary text or uploads SMS bodies. */
public final class SmsParser {
    private SmsParser() {}
    private static final int FLAGS = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
    private static final String MONEY = "(?:[0-9]+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3}|[0-9]{1,3}(?:,[0-9]{3})+)(?:\\.[0-9]{1,2})?";
    private static final Pattern SBI_SENDER = Pattern.compile("^(?:[A-Z]{2}-)?(?:SBIUPI|SBISMS|SBIPSG|SBIINB|SBIATM|SBIBNK|SBIPAY)(?:-[A-Z])?$", FLAGS);
    private static final Pattern PNB_SENDER = Pattern.compile("^(?:[A-Z]{2}-)?(?:PNBSMS|PNBUPI|PNBANK|PNBONE|PNBMSG)(?:-[A-Z])?$", FLAGS);
    private static final Pattern SBI = Pattern.compile(
        "^Dear UPI user A/C X([0-9]{4}) debited by ("+MONEY+") on date ([0-9]{1,2}[A-Za-z]{3}[0-9]{2}) trf to (.{1,100}?) Ref\\s*no\\.?\\s*([0-9]{12})(?: If not u\\? call-[0-9-]+(?: for other services-[0-9-]+)?)?\\s*-SBI$", FLAGS);
    private static final Pattern PNB = Pattern.compile(
        "^A/c X([0-9]{4}) (credited|debited) for INR ("+MONEY+") on ([0-9]{2}-[0-9]{2}-[0-9]{2}) ([0-9]{2}:[0-9]{2}:[0-9]{2}) (by|to) (.{1,100}?) thru UPI\\.?\\s*(?:AvlBal INR (-?"+MONEY+")\\s*)?\\(UPI:([0-9]{12})\\)\\.?\\s*-PNB$", FLAGS);
    private static final Pattern EXCLUDED = Pattern.compile("\\b(?:OTP|one time password|failed|declined|unsuccessful)\\b", FLAGS);
    private static final DateTimeFormatter SBI_DATE = new DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern("dMMM").appendValueReduced(ChronoField.YEAR,2,2,2000).toFormatter(Locale.ENGLISH).withResolverStyle(ResolverStyle.STRICT);
    private static final DateTimeFormatter PNB_DATE = new DateTimeFormatterBuilder().appendPattern("dd-MM-").appendValueReduced(ChronoField.YEAR,2,2,2000).appendPattern(" HH:mm:ss").toFormatter(Locale.ENGLISH).withResolverStyle(ResolverStyle.STRICT);
    private static final DateTimeFormatter UTC = new DateTimeFormatterBuilder().appendInstant(3).toFormatter();
    private static final ZoneOffset IST = ZoneOffset.ofHoursMinutes(5,30);

    public static final class Event {
        public final String bank,last4,direction,date,datePrecision,referenceId,counterparty;
        public final long amountPaise;
        public final Long availableBalancePaise;
        Event(String bank,String last4,String direction,long amountPaise,String date,String precision,String referenceId,String counterparty,Long available) {
            this.bank=bank; this.last4=last4; this.direction=direction; this.amountPaise=amountPaise; this.date=date;
            this.datePrecision=precision; this.referenceId=referenceId; this.counterparty=counterparty; this.availableBalancePaise=available;
        }
        public String key() {
            try {
                String day = datePrecision.equals("DATE") ? date : Instant.parse(date).atOffset(IST).toLocalDate().toString();
                byte[] digest=MessageDigest.getInstance("SHA-256").digest((bank+"|"+last4+"|"+day+"|"+referenceId+"|"+direction+"|"+amountPaise).getBytes(StandardCharsets.UTF_8));
                StringBuilder out=new StringBuilder(); for(byte b:digest)out.append(String.format(Locale.ROOT,"%02x",b&255)); return out.toString();
            } catch(Exception e){throw new IllegalStateException("Event key unavailable");}
        }
    }
    private static long paise(String amount,boolean balance) {
        long result=new BigDecimal(amount.replace(",","")).movePointRight(2).longValueExact();
        long cap=balance?100000000000000L:10000000000000L;
        if(result>cap||result< -cap||(!balance&&result<=0))throw new IllegalArgumentException();
        return result;
    }
    private static String counterparty(String value) {
        return value.replaceAll("[\\p{L}\\p{N}._+%-]+@[\\p{L}\\p{N}.-]+"," ")
            .replaceAll("(?i)https?://\\S+"," ").replaceAll("[0-9]{4,}"," ")
            .replaceAll("[^\\p{L}\\p{N} .&'-]"," ").replaceAll("\\s+"," ").trim();
    }
    public static Event parse(String sender,String body) {
        if(sender==null||body==null||body.length()>1800||EXCLUDED.matcher(body).find())return null;
        String text=body.trim().replaceAll("\\s+"," ");
        try {
            if(SBI_SENDER.matcher(sender.trim()).matches()){
                Matcher m=SBI.matcher(text); if(!m.matches())return null;
                return new Event("SBI",m.group(1),"DEBIT",paise(m.group(2),false),LocalDate.parse(m.group(3),SBI_DATE).toString(),"DATE",m.group(5),counterparty(m.group(4)),null);
            }
            if(PNB_SENDER.matcher(sender.trim()).matches()){
                Matcher m=PNB.matcher(text); if(!m.matches())return null;
                boolean credit=m.group(2).equalsIgnoreCase("credited");
                if(credit!=m.group(6).equalsIgnoreCase("by"))return null;
                Instant timestamp=LocalDateTime.parse(m.group(4)+" "+m.group(5),PNB_DATE).toInstant(IST);
                return new Event("PNB",m.group(1),credit?"CREDIT":"DEBIT",paise(m.group(3),false),UTC.format(timestamp),"DATETIME",m.group(9),counterparty(m.group(7)),m.group(8)==null?null:paise(m.group(8),true));
            }
        }catch(RuntimeException ignored){return null;}
        return null;
    }
}
