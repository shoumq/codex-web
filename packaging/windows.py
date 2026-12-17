"""Build a self-contained, per-user MSI from package.py's clean ZIP using WiX 3."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/".local/release"
DIST = ROOT/"dist/downloads"
WIX = CACHE/"wix3"
VERSION = (ROOT/"studio_version.txt").read_text().strip()
UPGRADE = uuid.UUID("F18901BA-FC57-45BD-A794-5015381A320C")


def add(parent,tag,**attrs):
    return ET.SubElement(parent,tag,attrs)


def identifier(kind,path):
    return kind + hashlib.sha256(path.as_posix().encode()).hexdigest()[:26]


def build():
    DIST.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        tmp=Path(tmp)
        root=tmp/"Relay/runtime"
        with ZipFile(ROOT/"dist/GPT-Studio-Windows-x64.zip") as data:
            for name in data.namelist():
                if name.startswith("Relay/runtime/") and not name.startswith("Relay/runtime/bin/"):
                    data.extract(name,tmp)
        for filename in ["accounts.py","storage.py","desktop.py","codex_client.py","projects.py","server.py","updates.py","studio_release.py","studio_tools.py","studio_version.txt","relay.ico"]:
            shutil.copyfile(ROOT/filename,root/filename)
        subprocess.run(["go","build","-trimpath","-ldflags=-H windowsgui -s -w",
                        "-o",root/"studio-apply.exe",ROOT/"packaging/apply_windows.go"],check=True)
        wix=ET.Element("Wix",xmlns="http://schemas.microsoft.com/wix/2006/wi")
        product=add(wix,"Product",Id="*",Name="GPT Studio",Language="1049",Codepage="1251",
                    Version=VERSION,Manufacturer="GPT Studio",UpgradeCode=str(UPGRADE))
        add(product,"Package",InstallerVersion="500",Compressed="yes",InstallScope="perUser",
            InstallPrivileges="limited",SummaryCodepage="1251")
        add(product,"MajorUpgrade",DowngradeErrorMessage="Уже установлена более новая версия GPT Studio.")
        add(product,"MediaTemplate",EmbedCab="yes",CompressionLevel="high")
        add(product,"Icon",Id="Relay.ico",SourceFile=str(root/"relay.ico"))
        add(product,"Property",Id="ARPPRODUCTICON",Value="Relay.ico")
        add(product,"Property",Id="ARPNOMODIFY",Value="1")
        target=add(product,"Directory",Id="TARGETDIR",Name="SourceDir")
        apps=add(add(target,"Directory",Id="LocalAppDataFolder"),"Directory",Id="Programs",Name="Programs")
        app=add(apps,"Directory",Id="INSTALLDIR",Name="Relay Desktop")
        menu=add(target,"Directory",Id="ProgramMenuFolder")
        feature=add(product,"Feature",Id="Relay",Title="GPT Studio",Level="1")
        def component(parent,key):
            name="C"+key
            node=add(parent,"Component",Id=name,Guid=str(uuid.uuid5(UPGRADE,key)),Win64="yes")
            add(node,"RegistryValue",Root="HKCU",Key=r"Software\RelayDesktop\Components",
                Name=key,Type="integer",Value="1",KeyPath="yes")
            add(feature,"ComponentRef",Id=name)
            return node

        def directory(folder,parent):
            key=identifier("D",folder.relative_to(root))
            node=component(parent,key)
            add(node,"RemoveFolder",Id="Remove"+key,On="uninstall")
            for item in sorted(folder.iterdir()):
                if item.is_dir():
                    sub=add(parent,"Directory",Id=identifier("D",item.relative_to(root)),Name=item.name)
                    directory(item,sub)
                else:
                    file_id="PythonGUI" if item==root/"pythonw.exe" else identifier("F",item.relative_to(root))
                    add(node,"File",Id=file_id,Source=str(item),Name=item.name)
        directory(root,app)
        link=component(menu,"StartMenu")
        add(link,"RemoveFolder",Id="EmptyPrograms",Directory="Programs",On="uninstall")
        add(link,"Shortcut",Id="StartRelay",Name="GPT Studio",Target="[#PythonGUI]",
            Arguments='-B -X utf8 "[INSTALLDIR]desktop.py"',WorkingDirectory="INSTALLDIR",Icon="Relay.ico")
        add(product,"UIRef",Id="WixUI_Common")
        ui=add(product,"UI")
        for style,size in [("Normal","8"),("Bigger","12"),("Title","9")]:
            add(ui,"TextStyle",Id="WixUI_Font_"+style,FaceName="Tahoma",Size=size)
        add(product,"Property",Id="DefaultUIFont",Value="WixUI_Font_Normal")
        for dialog_id in ("ErrorDlg","FatalError","FilesInUse","MsiRMFilesInUse","UserExit","ExitDialog"):
            add(ui,"DialogRef",Id=dialog_id)
        add(ui,"Publish",Dialog="ExitDialog",Control="Finish",Event="EndDialog",Value="Return",Order="999").text="1"
        dialog=add(ui,"Dialog",Id="InstallRelay",Width="345",Height="163",Title="GPT Studio")
        add(dialog,"Control",Id="Heading",Type="Text",X="18",Y="15",Width="308",Height="20",
            Text="Установка GPT Studio "+VERSION)
        add(dialog,"Control",Id="Details",Type="Text",X="18",Y="43",Width="307",Height="65",
            Text="Приложение установится для текущего пользователя. Ярлык появится в меню «Пуск». Для работы понадобятся WebView2 и Codex CLI. Перед обновлением закройте GPT Studio или Relay.")
        add(dialog,"Control",Id="Line",Type="Line",X="0",Y="115",Width="345",Height="0")
        for key,text,action,x in [("OK","Установить","Return",165),("Cancel","Отмена","Exit",249)]:
            control=add(dialog,"Control",Id=key,Type="PushButton",X=str(x),Y="127",Width="78",Height="21",
                        Text=text,**{("Default" if key=="OK" else "Cancel"):"yes"})
            add(control,"Publish",Event="EndDialog",Value=action).text="1"
        sequence=add(ui,"InstallUISequence")
        add(sequence,"Show",Dialog="InstallRelay",Before="ExecuteAction").text="NOT Installed AND UILevel = 5"
        ET.ElementTree(wix).write(tmp/"relay.wxs",encoding="utf-8",xml_declaration=True)
        subprocess.run([WIX/"candle.exe","-nologo","-arch","x64","relay.wxs"],cwd=tmp,check=True)
        # This package is intentionally per-user only (ICE91 warns about ALLUSERS installs).
        subprocess.run([WIX/"light.exe","-nologo","-ext",WIX/"WixUIExtension.dll","-cultures:ru-ru","-sice:ICE91",
                        "-out",DIST/"GPT-Studio-Windows-x64.msi",
                        "-pdbout",CACHE/"Relay.wixpdb","relay.wixobj"],cwd=tmp,check=True)


if __name__=="__main__":
    build()
