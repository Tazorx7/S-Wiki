param([Parameter(Mandatory=$true)][string]$Output)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$screen = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($screen)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.Location = $bounds.Location
$form.Size = $bounds.Size
$form.BackColor = [System.Drawing.Color]::Black
$form.Opacity = 0.45
$form.TopMost = $true
$form.Cursor = [System.Windows.Forms.Cursors]::Cross

$script:start = $null
$script:rect = [System.Drawing.Rectangle]::Empty

$form.Add_MouseDown({ param($s, $e) $script:start = $e.Location; $script:rect = [System.Drawing.Rectangle]::Empty; $s.Invalidate() })
$form.Add_MouseMove({
    param($s, $e)
    if ($null -ne $script:start) {
        $x = [Math]::Min($script:start.X, $e.X)
        $y = [Math]::Min($script:start.Y, $e.Y)
        $w = [Math]::Abs($script:start.X - $e.X)
        $h = [Math]::Abs($script:start.Y - $e.Y)
        $script:rect = New-Object System.Drawing.Rectangle $x, $y, $w, $h
        $s.Invalidate()
    }
})
$form.Add_Paint({
    param($s, $e)
    if ($script:rect.Width -gt 0 -and $script:rect.Height -gt 0) {
        $e.Graphics.DrawRectangle([System.Drawing.Pens]::Yellow, $script:rect)
    }
})
$form.Add_MouseUp({
    param($s, $e)
    if ($script:rect.Width -gt 0 -and $script:rect.Height -gt 0) {
        $crop = New-Object System.Drawing.Bitmap $script:rect.Width, $script:rect.Height
        $cropGraphics = [System.Drawing.Graphics]::FromImage($crop)
        $dest = New-Object System.Drawing.Rectangle 0, 0, $script:rect.Width, $script:rect.Height
        $cropGraphics.DrawImage($screen, $dest, $script:rect, [System.Drawing.GraphicsUnit]::Pixel)
        $crop.Save($Output, [System.Drawing.Imaging.ImageFormat]::Png)
        $cropGraphics.Dispose()
        $crop.Dispose()
    }
    $s.Close()
})
$form.Add_KeyDown({ param($s, $e) if ($e.KeyCode -eq 'Escape') { $s.Close() } })

$form.ShowDialog() | Out-Null
$graphics.Dispose()
$screen.Dispose()
$form.Dispose()
