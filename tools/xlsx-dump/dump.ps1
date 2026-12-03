param([string]$S, [string]$Mode = "cells")
$nsu = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
$ss = New-Object System.Collections.Generic.List[string]
$ssPath = Join-Path $S "xl\sharedStrings.xml"
if (Test-Path $ssPath) {
  [xml]$ssx = Get-Content -Raw -Encoding UTF8 $ssPath
  $nsm = New-Object System.Xml.XmlNamespaceManager($ssx.NameTable)
  $nsm.AddNamespace("m", $nsu)
  foreach ($si in $ssx.SelectNodes("/m:sst/m:si", $nsm)) {
    $txt = ""
    foreach ($t in $si.SelectNodes(".//m:t", $nsm)) { $txt += $t.InnerText }
    $ss.Add($txt)
  }
}
function ColIdx([string]$ref) {
  $letters = ($ref -replace '[0-9]','')
  $n = 0
  foreach ($ch in $letters.ToCharArray()) { $n = $n*26 + ([int][char]$ch - 64) }
  return $n
}
$sb = New-Object System.Text.StringBuilder
if ($Mode -eq "cells") {
  [xml]$sh = Get-Content -Raw -Encoding UTF8 (Join-Path $S "xl\worksheets\sheet1.xml")
  $nsm2 = New-Object System.Xml.XmlNamespaceManager($sh.NameTable)
  $nsm2.AddNamespace("m", $nsu)
  foreach ($row in $sh.SelectNodes("/m:worksheet/m:sheetData/m:row", $nsm2)) {
    $r = [int]$row.GetAttribute("r")
    foreach ($c in $row.SelectNodes("m:c", $nsm2)) {
      $ref = $c.GetAttribute("r")
      $t = $c.GetAttribute("t")
      $vNode = $c.SelectSingleNode("m:v", $nsm2)
      $fNode = $c.SelectSingleNode("m:f", $nsm2)
      $v = ""
      if ($t -eq "s" -and $vNode) { $v = $ss[[int]$vNode.InnerText] }
      elseif ($t -eq "inlineStr") { $isn = $c.SelectSingleNode("m:is", $nsm2); if ($isn) { $v = $isn.InnerText } }
      elseif ($vNode) { $v = $vNode.InnerText }
      $f = ""
      if ($fNode) { $f = $fNode.InnerText }
      if ($v -eq "" -and $f -eq "") { continue }
      $letters = ($ref -replace '[0-9]','')
      $col = ColIdx $ref
      $v = $v -replace "[\t\r\n]"," "
      $f = $f -replace "[\t\r\n]"," "
      [void]$sb.Append("$r`t$col`t$letters`t$t`t$v`t$f`n")
    }
  }
} elseif ($Mode -eq "comments") {
  [xml]$cm = Get-Content -Raw -Encoding UTF8 (Join-Path $S "xl\comments1.xml")
  $nsm3 = New-Object System.Xml.XmlNamespaceManager($cm.NameTable)
  $nsm3.AddNamespace("m", $nsu)
  foreach ($c in $cm.SelectNodes("/m:comments/m:commentList/m:comment", $nsm3)) {
    $ref = $c.GetAttribute("ref")
    $txt = ""
    foreach ($t in $c.SelectNodes(".//m:t", $nsm3)) { $txt += $t.InnerText }
    $txt = $txt -replace "[\t\r\n]+"," "
    [void]$sb.Append("$ref`t$txt`n")
  }
}
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::Out.Write($sb.ToString())
