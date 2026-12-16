Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

# Hotkey API tramite P/Invoke
Add-Type -TypeDefinition '
using System;
using System.Runtime.InteropServices;
public class HotkeyAPI {
    [DllImport("user32.dll")]
    public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
    [DllImport("user32.dll")]
    public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
'

# CONFIGURAZIONE: metti questo file nella stessa cartella dei .pptx
$cartella = "$PSScriptRoot"

$script:files  = @()
$script:indice = -1
$script:ppApp  = $null

function Get-PPTFiles {
    return Get-ChildItem -Path $cartella -Filter "*.pptx" -File |
           Sort-Object { [regex]::Replace($_.Name, '\d+', { $args[0].Value.PadLeft(10,'0') }) }
}

function Apri-Presentazione($path) {
    try {
        Chiudi-Presentazione
        $script:ppApp = New-Object -ComObject PowerPoint.Application
        $script:ppApp.Visible = [Microsoft.Office.Core.MsoTriState]::msoTrue
        $pres = $script:ppApp.Presentations.Open($path, $false, $false, $true)
        $pres.SlideShowSettings.ShowType = 1
        $pres.SlideShowSettings.Run()
        return $true
    } catch {
        return $false
    }
}

function Chiudi-Presentazione {
    try {
        if ($script:ppApp -ne $null) {
            $script:ppApp.Quit()
            [System.Runtime.InteropServices.Marshal]::ReleaseComObject($script:ppApp) | Out-Null
            $script:ppApp = $null
        }
        Get-Process -Name "POWERPNT" -ErrorAction SilentlyContinue | Stop-Process -Force
        Start-Sleep -Milliseconds 500
    } catch {}
}

[xml]$xaml = @"
<Window
    xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
    xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
    Title="PPT Playlist - Vision Sistemi"
    Width="520" Height="760"
    WindowStartupLocation="CenterScreen"
    ResizeMode="CanResize"
    Background="#0F0F13"
    FontFamily="Segoe UI">
  <Window.Resources>
    <Style x:Key="BtnPrimary" TargetType="Button">
      <Setter Property="Background" Value="#2563EB"/>
      <Setter Property="Foreground" Value="White"/>
      <Setter Property="FontSize" Value="15"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Padding" Value="0,14"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border Background="{TemplateBinding Background}" CornerRadius="8" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True"><Setter Property="Background" Value="#1D4ED8"/></Trigger>
              <Trigger Property="IsPressed" Value="True"><Setter Property="Background" Value="#1E40AF"/></Trigger>
              <Trigger Property="IsEnabled" Value="False"><Setter Property="Background" Value="#374151"/><Setter Property="Foreground" Value="#6B7280"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="BtnDanger" TargetType="Button">
      <Setter Property="Background" Value="#DC2626"/>
      <Setter Property="Foreground" Value="White"/>
      <Setter Property="FontSize" Value="15"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Padding" Value="0,14"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border Background="{TemplateBinding Background}" CornerRadius="8" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True"><Setter Property="Background" Value="#B91C1C"/></Trigger>
              <Trigger Property="IsPressed" Value="True"><Setter Property="Background" Value="#991B1B"/></Trigger>
              <Trigger Property="IsEnabled" Value="False"><Setter Property="Background" Value="#374151"/><Setter Property="Foreground" Value="#6B7280"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="BtnSecondary" TargetType="Button">
      <Setter Property="Background" Value="#1F2937"/>
      <Setter Property="Foreground" Value="#D1D5DB"/>
      <Setter Property="FontSize" Value="13"/>
      <Setter Property="Padding" Value="0,10"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border Background="{TemplateBinding Background}" CornerRadius="6" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True"><Setter Property="Background" Value="#374151"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>
  <Grid Margin="20">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
    </Grid.RowDefinitions>
    <StackPanel Grid.Row="0" Margin="0,0,0,16">
      <TextBlock Text="PPT PLAYLIST" FontSize="11" FontWeight="Bold" Foreground="#6B7280" Margin="0,0,0,4"/>
      <TextBlock x:Name="txtCartella" Text="Caricamento..." FontSize="12" Foreground="#4B5563" TextTrimming="CharacterEllipsis"/>
    </StackPanel>
    <Button x:Name="btnRicarica" Grid.Row="1" Style="{StaticResource BtnSecondary}" Content="Ricarica cartella" Margin="0,0,0,12"/>
    <Border Grid.Row="2" Background="#1A1A24" CornerRadius="10" Margin="0,0,0,16">
      <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="8">
        <ListBox x:Name="lstFiles" Background="Transparent" BorderThickness="0"
                 ScrollViewer.HorizontalScrollBarVisibility="Disabled" HorizontalContentAlignment="Stretch">
          <ListBox.ItemContainerStyle>
            <Style TargetType="ListBoxItem">
              <Setter Property="Background" Value="Transparent"/>
              <Setter Property="Foreground" Value="#9CA3AF"/>
              <Setter Property="Padding" Value="12,10"/>
              <Setter Property="Margin" Value="0,2"/>
              <Setter Property="Template">
                <Setter.Value>
                  <ControlTemplate TargetType="ListBoxItem">
                    <Border Background="{TemplateBinding Background}" CornerRadius="6" Padding="{TemplateBinding Padding}">
                      <ContentPresenter/>
                    </Border>
                    <ControlTemplate.Triggers>
                      <Trigger Property="IsSelected" Value="True"><Setter Property="Background" Value="#1E3A5F"/><Setter Property="Foreground" Value="#FFFFFF"/></Trigger>
                      <Trigger Property="IsMouseOver" Value="True"><Setter Property="Background" Value="#252535"/></Trigger>
                    </ControlTemplate.Triggers>
                  </ControlTemplate>
                </Setter.Value>
              </Setter>
            </Style>
          </ListBox.ItemContainerStyle>
        </ListBox>
      </ScrollViewer>
    </Border>
    <Border Grid.Row="3" Background="#1A1A24" CornerRadius="8" Padding="14,10" Margin="0,0,0,16">
      <StackPanel Orientation="Horizontal">
        <Ellipse x:Name="statusDot" Width="8" Height="8" Fill="#6B7280" VerticalAlignment="Center" Margin="0,0,10,0"/>
        <TextBlock x:Name="txtStatus" Text="Nessuna presentazione aperta" Foreground="#6B7280" FontSize="13" VerticalAlignment="Center"/>
      </StackPanel>
    </Border>
    <StackPanel Grid.Row="4">
      <Grid Margin="0,0,0,10">
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*"/>
          <ColumnDefinition Width="12"/>
          <ColumnDefinition Width="*"/>
        </Grid.ColumnDefinitions>
        <Button x:Name="btnChiudi" Grid.Column="0" Style="{StaticResource BtnDanger}" Content="Chiudi corrente" IsEnabled="False"/>
        <Button x:Name="btnAvanti" Grid.Column="2" Style="{StaticResource BtnPrimary}" Content="Prossima"/>
      </Grid>
      <Button x:Name="btnChiudiTutto" Style="{StaticResource BtnSecondary}" Content="Chiudi tutto e azzera playlist"/>
    </StackPanel>
    <Border Grid.Row="5" Background="#111118" CornerRadius="6" Padding="12,10" Margin="0,10,0,0">
      <Grid>
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*"/>
          <ColumnDefinition Width="*"/>
          <ColumnDefinition Width="*"/>
        </Grid.ColumnDefinitions>
        <StackPanel Grid.Column="0" HorizontalAlignment="Center">
          <TextBlock Text="Ctrl+F9" FontFamily="Consolas" FontSize="12" FontWeight="Bold" Foreground="#2563EB" HorizontalAlignment="Center"/>
          <TextBlock Text="Prossima" FontSize="10" Foreground="#4B5563" HorizontalAlignment="Center"/>
        </StackPanel>
        <StackPanel Grid.Column="1" HorizontalAlignment="Center">
          <TextBlock Text="Ctrl+F10" FontFamily="Consolas" FontSize="12" FontWeight="Bold" Foreground="#DC2626" HorizontalAlignment="Center"/>
          <TextBlock Text="Chiudi" FontSize="10" Foreground="#4B5563" HorizontalAlignment="Center"/>
        </StackPanel>
        <StackPanel Grid.Column="2" HorizontalAlignment="Center">
          <TextBlock Text="Ctrl+F11" FontFamily="Consolas" FontSize="12" FontWeight="Bold" Foreground="#6B7280" HorizontalAlignment="Center"/>
          <TextBlock Text="Mostra tool" FontSize="10" Foreground="#4B5563" HorizontalAlignment="Center"/>
        </StackPanel>
      </Grid>
    </Border>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$lstFiles       = $window.FindName("lstFiles")
$txtStatus      = $window.FindName("txtStatus")
$statusDot      = $window.FindName("statusDot")
$txtCartella    = $window.FindName("txtCartella")
$btnAvanti      = $window.FindName("btnAvanti")
$btnChiudi      = $window.FindName("btnChiudi")
$btnRicarica    = $window.FindName("btnRicarica")
$btnChiudiTutto = $window.FindName("btnChiudiTutto")

function Imposta-Status($testo, $colore) {
    $txtStatus.Text = $testo
    $c = [Windows.Media.SolidColorBrush][Windows.Media.ColorConverter]::ConvertFromString($colore)
    $statusDot.Fill = $c
    $txtStatus.Foreground = $c
}

function Aggiorna-UI {
    $lstFiles.Items.Clear()
    $script:files = Get-PPTFiles
    $txtCartella.Text = $cartella

    if ($script:files.Count -eq 0) {
        $item = New-Object Windows.Controls.TextBlock
        $item.Text = "Nessun file .pptx trovato"
        $item.Foreground = [Windows.Media.Brushes]::Gray
        $item.FontStyle = "Italic"
        $lstFiles.Items.Add($item) | Out-Null
        return
    }

    for ($i = 0; $i -lt $script:files.Count; $i++) {
        $panel = New-Object Windows.Controls.StackPanel
        $panel.Orientation = "Horizontal"

        $num = New-Object Windows.Controls.TextBlock
        $num.Text = ("{0:D2}" -f ($i + 1)) + "."
        $num.Width = 32
        $num.Foreground = [Windows.Media.SolidColorBrush][Windows.Media.ColorConverter]::ConvertFromString("#4B5563")
        $num.FontFamily = "Consolas"
        $num.FontSize = 13
        $num.VerticalAlignment = "Center"

        $nome = New-Object Windows.Controls.TextBlock
        $nome.Text = $script:files[$i].BaseName
        $nome.FontSize = 13
        $nome.VerticalAlignment = "Center"
        $nome.TextTrimming = "CharacterEllipsis"

        if ($i -eq $script:indice) {
            $nome.Foreground = [Windows.Media.Brushes]::White
            $nome.FontWeight = "SemiBold"
            $tag = New-Object Windows.Controls.TextBlock
            $tag.Text = "  IN CORSO"
            $tag.FontSize = 10
            $tag.FontWeight = "Bold"
            $tag.Foreground = [Windows.Media.SolidColorBrush][Windows.Media.ColorConverter]::ConvertFromString("#22C55E")
            $tag.VerticalAlignment = "Center"
            $panel.Children.Add($num) | Out-Null
            $panel.Children.Add($nome) | Out-Null
            $panel.Children.Add($tag) | Out-Null
        } elseif ($i -lt $script:indice) {
            $nome.Foreground = [Windows.Media.SolidColorBrush][Windows.Media.ColorConverter]::ConvertFromString("#374151")
            $check = New-Object Windows.Controls.TextBlock
            $check.Text = "  OK"
            $check.FontSize = 10
            $check.Foreground = [Windows.Media.SolidColorBrush][Windows.Media.ColorConverter]::ConvertFromString("#374151")
            $check.VerticalAlignment = "Center"
            $panel.Children.Add($num) | Out-Null
            $panel.Children.Add($nome) | Out-Null
            $panel.Children.Add($check) | Out-Null
        } else {
            $nome.Foreground = [Windows.Media.SolidColorBrush][Windows.Media.ColorConverter]::ConvertFromString("#9CA3AF")
            $panel.Children.Add($num) | Out-Null
            $panel.Children.Add($nome) | Out-Null
        }

        $lstFiles.Items.Add($panel) | Out-Null
    }

    if ($script:indice -ge 0 -and $script:indice -lt $lstFiles.Items.Count) {
        $lstFiles.ScrollIntoView($lstFiles.Items[$script:indice])
        $lstFiles.SelectedIndex = $script:indice
    }
}

function Dai-Focus-PowerPoint {
    Start-Sleep -Milliseconds 1500
    $ppProc = Get-Process -Name "POWERPNT" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($ppProc) {
        [HotkeyAPI]::ShowWindow($ppProc.MainWindowHandle, 9) | Out-Null
        [HotkeyAPI]::SetForegroundWindow($ppProc.MainWindowHandle) | Out-Null
    }
}

function Apri-Indice($i) {
    $path = $script:files[$i].FullName
    Imposta-Status "Apertura in corso..." "#F59E0B"
    $window.Dispatcher.Invoke([Action]{}, "Background")

    $ok = Apri-Presentazione $path

    if ($ok) {
        $script:indice = $i
        $btnChiudi.IsEnabled = $true
        Imposta-Status ("In corso: " + $script:files[$i].BaseName) "#22C55E"
        if ($i -eq $script:files.Count - 1) {
            $btnAvanti.Content = "Fine playlist"
            $btnAvanti.IsEnabled = $false
        } else {
            $btnAvanti.Content = "Prossima"
            $btnAvanti.IsEnabled = $true
        }
        Aggiorna-UI
        Dai-Focus-PowerPoint
    } else {
        Imposta-Status "Errore apertura file" "#EF4444"
        Aggiorna-UI
    }
}

# ── EVENTI BOTTONI ───────────────────────────────────────────────

$btnRicarica.Add_Click({
    Aggiorna-UI
    Imposta-Status ("Ricaricata: " + $script:files.Count + " file trovati") "#6B7280"
})

$btnAvanti.Add_Click({
    if ($script:files.Count -eq 0) { return }
    $prossimo = $script:indice + 1
    if ($prossimo -ge $script:files.Count) {
        Imposta-Status "Fine playlist" "#F59E0B"
        return
    }
    Apri-Indice $prossimo
})

$btnChiudi.Add_Click({
    Chiudi-Presentazione
    $btnChiudi.IsEnabled = $false
    Imposta-Status "Presentazione chiusa" "#6B7280"
})

$btnChiudiTutto.Add_Click({
    Chiudi-Presentazione
    $script:indice = -1
    $btnChiudi.IsEnabled = $false
    $btnAvanti.Content = "Prossima"
    $btnAvanti.IsEnabled = $true
    Aggiorna-UI
    Imposta-Status "Tutto chiuso - playlist azzerata" "#6B7280"
})

$lstFiles.Add_MouseDoubleClick({
    $i = $lstFiles.SelectedIndex
    if ($i -lt 0 -or $i -ge $script:files.Count) { return }
    Apri-Indice $i
})

# ── HOTKEY GLOBALI ───────────────────────────────────────────────
# Registrazione dopo che la finestra e' inizializzata

$window.Add_SourceInitialized({
    $helper = New-Object System.Windows.Interop.WindowInteropHelper($window)
    $hwnd = $helper.Handle

    # MOD_CONTROL = 0x0002 | F9=0x78, F10=0x79, F11=0x7A
    [HotkeyAPI]::RegisterHotKey($hwnd, 1, 0x0002, 0x78) | Out-Null  # Ctrl+F9  = Prossima
    [HotkeyAPI]::RegisterHotKey($hwnd, 2, 0x0002, 0x79) | Out-Null  # Ctrl+F10 = Chiudi
    [HotkeyAPI]::RegisterHotKey($hwnd, 3, 0x0002, 0x7A) | Out-Null  # Ctrl+F11 = Mostra tool

    $src = [System.Windows.Interop.HwndSource]::FromHwnd($hwnd)
    $src.AddHook([System.Windows.Interop.HwndSourceHook]{
        param($hwnd2, $msg, $wParam, $lParam, [ref]$handled)
        if ($msg -eq 0x0312) {
            switch ([int]$wParam) {
                1 {
                    # Ctrl+F9: Prossima
                    if ($script:files.Count -gt 0) {
                        $prossimo = $script:indice + 1
                        if ($prossimo -lt $script:files.Count) {
                            Apri-Indice $prossimo
                        }
                    }
                    $handled.Value = $true
                }
                2 {
                    # Ctrl+F10: Chiudi corrente
                    Chiudi-Presentazione
                    $btnChiudi.IsEnabled = $false
                    Imposta-Status "Presentazione chiusa" "#6B7280"
                    $handled.Value = $true
                }
                3 {
                    # Ctrl+F11: Mostra tool
                    $window.Show()
                    $window.WindowState = "Normal"
                    $window.Activate()
                    $window.Topmost = $true
                    Start-Sleep -Milliseconds 100
                    $window.Topmost = $false
                    $handled.Value = $true
                }
            }
        }
        return [IntPtr]::Zero
    })
})

$window.Add_Closing({
    $helper = New-Object System.Windows.Interop.WindowInteropHelper($window)
    $hwnd = $helper.Handle
    [HotkeyAPI]::UnregisterHotKey($hwnd, 1) | Out-Null
    [HotkeyAPI]::UnregisterHotKey($hwnd, 2) | Out-Null
    [HotkeyAPI]::UnregisterHotKey($hwnd, 3) | Out-Null
    Chiudi-Presentazione
})

# ── AVVIO ────────────────────────────────────────────────────────
Aggiorna-UI
Imposta-Status ("Pronto - " + $script:files.Count + " presentazioni in coda") "#6B7280"
$window.ShowDialog() | Out-Null
