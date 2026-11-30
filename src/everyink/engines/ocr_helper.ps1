param(
    [string]$BatchJsonPath,
    [string]$OutputJsonPath
)

$ErrorActionPreference = "Stop"

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = [System.WindowsRuntimeSystemExtensions].GetMethods() | ? { 
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' 
}

function Await($asyncOperation, $type) {
    $netTask = $asTaskGeneric[0].MakeGenericMethod($type).Invoke($null, @($asyncOperation))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {
    $avail = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
    if ($avail.Count -gt 0) {
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($avail[0])
    }
}

if ($null -eq $engine) {
    Write-Error "No Windows Media OCR engine could be initialized."
    exit 1
}

$rawJson = [System.IO.File]::ReadAllText($BatchJsonPath, [System.Text.Encoding]::UTF8)
$paths = ConvertFrom-Json $rawJson

$results = @()

foreach ($item in $paths) {
    $id = $item.id
    $imgPath = [System.IO.Path]::GetFullPath($item.path)
    try {
        if (-not (Test-Path -LiteralPath $imgPath)) {
            $results += @{ id = $id; success = $false; error = "File not found: $imgPath"; text = ""; lines = @() }
            continue
        }

        $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($imgPath)) ([Windows.Storage.StorageFile])
        $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $softwareBmp = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

        $ocrResult = Await ($engine.RecognizeAsync($softwareBmp)) ([Windows.Media.Ocr.OcrResult])

        # Extract all lines with bounding geometry
        $rawLines = @()
        foreach ($line in $ocrResult.Lines) {
            $words = @()
            $yMin = [double]::MaxValue
            $xMin = [double]::MaxValue
            $yMax = [double]::MinValue
            $xMax = [double]::MinValue

            foreach ($w in $line.Words) {
                $words += $w.Text
                $r = $w.BoundingRect
                if ($r.Y -lt $yMin) { $yMin = $r.Y }
                if ($r.X -lt $xMin) { $xMin = $r.X }
                if (($r.Y + $r.Height) -gt $yMax) { $yMax = ($r.Y + $r.Height) }
                if (($r.X + $r.Width) -gt $xMax) { $xMax = ($r.X + $r.Width) }
            }

            $lineText = ($words -join ' ').Trim()
            if ($lineText.Length -gt 0) {
                $rawLines += [PSCustomObject]@{
                    Text = $lineText
                    X = [Math]::Round($xMin, 1)
                    Y = [Math]::Round($yMin, 1)
                    Width = [Math]::Round($xMax - $xMin, 1)
                    Height = [Math]::Round($yMax - $yMin, 1)
                    Bottom = [Math]::Round($yMax, 1)
                    Right = [Math]::Round($xMax, 1)
                }
            }
        }

        if ($rawLines.Count -eq 0) {
            $results += @{
                id = $id
                success = $true
                text = ""
                lines = @()
                angle = $ocrResult.TextAngle
                has_paragraph_spacing = $false
            }
            continue
        }

        # Calculate median line height for smart row grouping & paragraph spacing
        $heights = $rawLines | ForEach-Object { $_.Height } | Sort-Object
        $medianHeight = $heights[[Math]::Floor($heights.Count / 2)]
        if ($medianHeight -le 0) { $medianHeight = 16.0 }

        # Check if text is predominantly vertical columns (e.g. vertical text)
        $verticalLinesCount = 0
        foreach ($l in $rawLines) {
            if ($l.Height -gt ($l.Width * 1.4) -and $l.Text.Length -gt 1) {
                $verticalLinesCount++
            }
        }
        $isVerticalText = ($verticalLinesCount -gt ($rawLines.Count * 0.4))

        $orderedLines = @()
        if ($isVerticalText) {
            # Vertical column reading: right-to-left or left-to-right columns, read from top to bottom
            $orderedLines = $rawLines | Sort-Object -Property @{ Expression = { - $_.X } }, @{ Expression = { $_.Y } }
        } else {
            # Standard horizontal reading: strictly sort from top to bottom, clustering same-row elements left to right
            $rowTolerance = [Math]::Max(4.0, $medianHeight * 0.45)
            $sortedByY = $rawLines | Sort-Object Y

            $rows = @()
            $currentRow = @()
            $currentRowY = -1.0

            foreach ($l in $sortedByY) {
                if ($currentRow.Count -eq 0) {
                    $currentRow = @($l)
                    $currentRowY = $l.Y
                } elseif ([Math]::Abs($l.Y - $currentRowY) -le $rowTolerance) {
                    $currentRow += $l
                } else {
                    $rows += ,($currentRow | Sort-Object X)
                    $currentRow = @($l)
                    $currentRowY = $l.Y
                }
            }
            if ($currentRow.Count -gt 0) {
                $rows += ,($currentRow | Sort-Object X)
            }

            foreach ($row in $rows) {
                $orderedLines += $row
            }
        }

        # Calculate line gaps to detect natural paragraph spacing
        $gaps = @()
        for ($i = 0; $i -lt ($orderedLines.Count - 1); $i++) {
            $curr = $orderedLines[$i]
            $next = $orderedLines[$i + 1]
            $gap = $next.Y - $curr.Bottom
            if ($gap -gt 0) { $gaps += $gap }
        }

        $medianGap = 4.0
        if ($gaps.Count -gt 0) {
            $sortedGaps = $gaps | Sort-Object
            $medianGap = $sortedGaps[[Math]::Floor($sortedGaps.Count / 2)]
        }
        $paragraphThreshold = [Math]::Max($medianHeight * 0.65, $medianGap * 1.55)

        # Assemble full text with top-to-bottom layout and intelligent paragraph spacing
        $formattedSegments = @()
        $cleanLines = @()

        for ($i = 0; $i -lt $orderedLines.Count; $i++) {
            $curr = $orderedLines[$i]
            $cleanLines += $curr.Text

            if ($i -eq 0) {
                $formattedSegments += $curr.Text
            } else {
                $prev = $orderedLines[$i - 1]
                $gap = $curr.Y - $prev.Bottom
                if ($gap -ge $paragraphThreshold) {
                    # New paragraph! Double newline for paragraph spacing
                    $formattedSegments += "`n`n" + $curr.Text
                } else {
                    # Continuation line within the same paragraph
                    $formattedSegments += "`n" + $curr.Text
                }
            }
        }

        $fullText = ($formattedSegments -join "")

        $results += @{
            id = $id
            success = $true
            text = $fullText
            lines = $cleanLines
            angle = $ocrResult.TextAngle
            has_paragraph_spacing = $true
            layout_mode = $(if ($isVerticalText) { "vertical_top_to_bottom" } else { "horizontal_top_to_bottom" })
        }
    } catch {
        $results += @{
            id = $id
            success = $false
            error = $_.Exception.Message
            text = ""
            lines = @()
        }
    }
}

$jsonStr = $results | ConvertTo-Json -Depth 6 -Compress
if ($OutputJsonPath -and $OutputJsonPath.Trim().Length -gt 0) {
    [System.IO.File]::WriteAllText($OutputJsonPath, $jsonStr, [System.Text.Encoding]::UTF8)
}
Write-Output $jsonStr
