#ifndef AppVersion
  #error AppVersion must be supplied by the build script.
#endif

[Setup]
AppId={{B7310A6D-B32E-4C18-8A64-584C9AE8CD5A}
AppName=XeroTest
AppVersion={#AppVersion}
DefaultDirName={autopf}\XeroTest
DefaultGroupName=XeroTest
UninstallDisplayIcon={app}\motor-tester.exe
OutputDir=..\app\release
OutputBaseFilename=XeroTest-Setup
SetupIconFile=..\app\public\motor-tester.ico
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest

[Files]
Source: "..\app\release\motor-tester.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\roborio\build\libs\roborio.jar"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\XeroTest"; Filename: "{app}\motor-tester.exe"
