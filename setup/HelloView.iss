[Setup]
AppId=HelloViewDesktop.Animenio
AppName=HelloView
AppVersion=5.0-preview.1
AppPublisher=Animenio
AppPublisherURL=https://github.com/Animenio/stremio-shell-ng
DefaultDirName={localappdata}\Programs\HelloView
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=HelloView-5.0-Setup-x64
SetupIconFile=..\images\stremio.ico
UninstallDisplayIcon={app}\HelloView.exe
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
DisableDirPage=yes
DisableProgramGroupPage=yes

[Languages]
Name: "italian"; MessagesFile: "compiler:Languages\Italian.isl"

[Files]
Source: "..\package\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\HelloView"; Filename: "{app}\HelloView.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\HelloView.exe"; Description: "Avvia HelloView"; Flags: nowait postinstall skipifsilent
