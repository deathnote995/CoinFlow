import com.coinflow.companion.SmsParser;
public class SmsParserTest {
    static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);System.out.println("PASS: "+message);}
    public static void main(String[] args){
        String s="Dear UPI user A/C X1234 debited by 200.00 on date 24Dec26 trf to DELHI METRO RAIL Refno 123456789012 If not u? call-1800111109 for other services-18001234-SBI";
        String p="A/c X5678 credited for INR 2056.00 on 20-12-26 23:58:34 by Sample  Person thru UPI.AvlBal INR 13399.77(UPI:234567890123).-PNB";
        var a=SmsParser.parse("VM-SBIUPI",s);check(a!=null,"SBI UPI template");
        check(a.amountPaise==20000&&a.date.equals("2026-12-24")&&a.datePrecision.equals("DATE")&&a.availableBalancePaise==null,"SBI date-only and exact amount");
        var b=SmsParser.parse("AX-PNBSMS",p);check(b!=null,"PNB UPI template");
        check(b.amountPaise==205600&&b.date.equals("2026-12-20T18:28:34.000Z")&&b.availableBalancePaise==1339977&&b.direction.equals("CREDIT"),"PNB IST time, amount and available balance");
        check(SmsParser.parse("9876543210",s)==null&&SmsParser.parse("VM-PNBSMS",s)==null,"Reject unknown sender and mismatched bank");
        check(SmsParser.parse("VM-SBIUPI",s.replace("24Dec26","31Feb26"))==null,"Reject invalid calendar dates");
        check(SmsParser.parse("VM-SBIUPI",s.replace("200.00","0.00"))==null&&SmsParser.parse("VM-SBIUPI",s.replace("200.00","200.001"))==null,"Reject invalid amounts");
        check(SmsParser.parse("AX-PNBSMS","Your OTP is 123456")==null,"Reject OTP");
        check(SmsParser.parse("VM-SBIUPI",s+" unexpected")==null,"Reject unmatched message");
        check(SmsParser.parse("AX-PNBSMS",p.replace("Sample  Person","someone@upi")).counterparty.isEmpty(),"Remove VPA");
        check(a.key().equals(SmsParser.parse("VM-SBIUPI",s).key()),"Stable retry identity");
        check(!a.key().equals(SmsParser.parse("VM-SBIUPI",s.replace("123456789012","999999999999")).key()),"Distinct reference identity");
    }
}
