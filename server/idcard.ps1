# Reads a Thai national ID card in a PC/SC reader through Windows' own winscard.dll, so nothing
# needs installing. Prints one line of JSON: {"reader":..., "fields":{"cid":"<hex>",...}} with each
# field's raw bytes (TIS-620 text, decoded by idcard-rules.js), or {"error":"<CODE>","detail":...}.
# Run by server/idcard.js; it reads only the fields the clinic uses (no photo).
$ErrorActionPreference = 'Stop'
$src = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class ThaiIdCard {
  [StructLayout(LayoutKind.Sequential)] public struct IoRequest { public uint Protocol; public uint Length; }
  [DllImport("winscard.dll")] static extern int SCardEstablishContext(uint scope, IntPtr r1, IntPtr r2, out IntPtr ctx);
  [DllImport("winscard.dll")] static extern int SCardReleaseContext(IntPtr ctx);
  [DllImport("winscard.dll", EntryPoint = "SCardListReadersW", CharSet = CharSet.Unicode)]
  static extern int SCardListReaders(IntPtr ctx, string groups, char[] readers, ref uint len);
  [DllImport("winscard.dll", EntryPoint = "SCardConnectW", CharSet = CharSet.Unicode)]
  static extern int SCardConnect(IntPtr ctx, string reader, uint share, uint protocols, out IntPtr card, out uint active);
  [DllImport("winscard.dll", EntryPoint = "SCardStatusW", CharSet = CharSet.Unicode)]
  static extern int SCardStatus(IntPtr card, char[] names, ref uint namesLen, out uint state, out uint protocol, byte[] atr, ref uint atrLen);
  [DllImport("winscard.dll")]
  static extern int SCardTransmit(IntPtr card, ref IoRequest send, byte[] cmd, int cmdLen, IntPtr recv, byte[] resp, ref int respLen);
  [DllImport("winscard.dll")] static extern int SCardDisconnect(IntPtr card, uint disposition);

  public class CardException : Exception { public string Code; public CardException(string code, string detail) : base(detail) { Code = code; } }

  static string Hex(int rc) { return "0x" + rc.ToString("X8"); }
  static string ErrorCode(int rc) {
    switch ((uint)rc) {
      case 0x8010002E: case 0x8010001D: case 0x80100017: return "NO_READER";   // no readers / service stopped / reader gone
      case 0x8010000C: case 0x80100069: case 0x80100066: case 0x80100067: return "NO_CARD"; // no card / removed / unresponsive / unpowered
      case 0x8010000B: return "BUSY";                                          // another program holds the card
      default: return "READ_FAIL";
    }
  }

  // Fields the clinic uses: name in Thai and English, number, birth date, gender, address.
  static readonly string[] Names = { "cid", "th", "en", "dob", "gender", "address" };
  static readonly int[][] Where = { new[] { 0x0004, 0x0D }, new[] { 0x0011, 0x64 }, new[] { 0x0075, 0x64 },
                                    new[] { 0x00D9, 0x08 }, new[] { 0x00E1, 0x01 }, new[] { 0x1579, 0x64 } };
  static readonly byte[] SelectApplet = { 0x00, 0xA4, 0x04, 0x00, 0x08, 0xA0, 0x00, 0x00, 0x00, 0x54, 0x48, 0x00, 0x01 };

  static byte[] Transmit(IntPtr card, uint protocol, byte[] cmd) {
    var io = new IoRequest { Protocol = protocol, Length = 8 };
    var resp = new byte[258]; int len = resp.Length;
    int rc = SCardTransmit(card, ref io, cmd, cmd.Length, IntPtr.Zero, resp, ref len);
    if (rc != 0) throw new CardException(ErrorCode(rc), "transmit " + Hex(rc));
    var outp = new byte[len]; Array.Copy(resp, outp, len); return outp;
  }

  // Sends a command and follows the card's "61 xx: get the response" (T=0) or "6C xx: ask for xx".
  static byte[] Command(IntPtr card, uint protocol, byte[] cmd, byte getResponseP2) {
    var r = Transmit(card, protocol, cmd);
    for (int i = 0; i < 4 && r.Length >= 2; i++) {
      byte sw1 = r[r.Length - 2], sw2 = r[r.Length - 1];
      if (sw1 == 0x61) r = Transmit(card, protocol, new byte[] { 0x00, 0xC0, 0x00, getResponseP2, sw2 });
      else if (sw1 == 0x6C) { var again = (byte[])cmd.Clone(); again[again.Length - 1] = sw2; r = Transmit(card, protocol, again); }
      else break;
    }
    if (r.Length < 2 || r[r.Length - 2] != 0x90 || r[r.Length - 1] != 0x00) throw new CardException("NOT_THAI_ID", "status " + BitConverter.ToString(r));
    var data = new byte[r.Length - 2]; Array.Copy(r, data, data.Length); return data;
  }

  static string ToHex(byte[] b) { var sb = new StringBuilder(); foreach (var x in b) sb.Append(x.ToString("x2")); return sb.ToString(); }

  public static Dictionary<string, string> Read(out string readerName) {
    IntPtr ctx; readerName = "";
    int rc = SCardEstablishContext(0, IntPtr.Zero, IntPtr.Zero, out ctx);
    if (rc != 0) throw new CardException(ErrorCode(rc), "context " + Hex(rc));
    try {
      uint len = 0;
      rc = SCardListReaders(ctx, null, null, ref len);
      if (rc != 0) throw new CardException(ErrorCode(rc), "list " + Hex(rc));
      var buf = new char[len];
      rc = SCardListReaders(ctx, null, buf, ref len);
      if (rc != 0) throw new CardException(ErrorCode(rc), "list " + Hex(rc));
      var readers = new string(buf).Split(new[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
      if (readers.Length == 0) throw new CardException("NO_READER", "no readers");
      CardException last = null;
      foreach (var reader in readers) {   // the first reader with a card in it
        IntPtr card; uint protocol;
        rc = SCardConnect(ctx, reader, 2 /* shared */, 3 /* T=0 or T=1 */, out card, out protocol);
        if (rc != 0) { last = new CardException(ErrorCode(rc), reader + ": connect " + Hex(rc)); continue; }
        try {
          uint nlen = 0, state, proto, atrLen = 36; var atr = new byte[36];
          SCardStatus(card, null, ref nlen, out state, out proto, atr, ref atrLen);
          byte p2 = (byte)(atrLen > 1 && atr[0] == 0x3B && atr[1] == 0x67 ? 0x01 : 0x00); // older cards answer GET RESPONSE on P2=1
          Command(card, protocol, SelectApplet, p2);
          var fields = new Dictionary<string, string>();
          for (int i = 0; i < Names.Length; i++) {
            var at = Where[i];
            var cmd = new byte[] { 0x80, 0xB0, (byte)(at[0] >> 8), (byte)(at[0] & 0xFF), 0x02, 0x00, (byte)at[1] };
            fields[Names[i]] = ToHex(Command(card, protocol, cmd, p2));
          }
          readerName = reader;
          return fields;
        } finally { SCardDisconnect(card, 0 /* leave */); }
      }
      throw last ?? new CardException("NO_CARD", "no card");
    } finally { SCardReleaseContext(ctx); }
  }
}
'@

function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) }
try {
  Add-Type -TypeDefinition $src -Language CSharp
  $reader = ''
  $fields = [ThaiIdCard]::Read([ref]$reader)
  $h = @{}; foreach ($k in $fields.Keys) { $h[$k] = $fields[$k] }
  Out-Json @{ reader = $reader; fields = $h }
} catch {
  $e = $_.Exception
  while ($e.InnerException) { $e = $e.InnerException }
  $code = if ($e -is [ThaiIdCard+CardException]) { $e.Code } else { 'READ_FAIL' }
  Out-Json @{ error = $code; detail = $e.Message }
}
