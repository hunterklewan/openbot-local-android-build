#!/usr/bin/env python3
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import xml.etree.ElementTree as ET

PATCH=Path(__file__).with_name("apply-overlay.py")
ANDROID="{http://schemas.android.com/apk/res/android}"

def fixture(root:Path, bad_policy=False):
    main=root/"app/src/main"
    src=main/"java/run/openbot/mobile/termux"
    src.mkdir(parents=True)
    app=src/"MainApplication.kt"
    app.write_text("""package run.openbot.mobile.termux
class MainApplication {
  fun getHost() = PackageList(this).packages.apply {
    // Expo manual package registration
  }
}
""")
    manifest=main/"AndroidManifest.xml"
    manifest.write_text("""<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET"/>
    <application android:networkSecurityConfig="@xml/openbot_network_security_config" android:usesCleartextTraffic="false">
        <service android:name=".ExistingService" android:exported="false" />
    </application>
</manifest>""")
    config=main/"res/xml/openbot_network_security_config.xml"
    config.parent.mkdir(parents=True)
    config.write_text(f"""<network-security-config>
    <base-config cleartextTrafficPermitted="{'true' if bad_policy else 'false'}"/>
    <domain-config cleartextTrafficPermitted="true">
    <domain>127.0.0.1</domain><domain>localhost</domain>
    </domain-config>
</network-security-config>""")
    return app,manifest,config

def apply(root):return subprocess.run(["python",str(PATCH),str(root)],capture_output=True,text=True)
with TemporaryDirectory() as name:
    root=Path(name)
    generated=root/"android"
    app,manifest,config=fixture(generated)
    original_config=config.read_bytes()
    r=apply(generated)
    assert r.returncode==0,r.stderr
    assert app.read_text().count("add(run.openbot.mobile.termux.overlay.OpenBotDockPackage())")==1
    assert len(list((app.parent/"overlay").iterdir()))==6
    assert config.read_bytes()==original_config
    tree=ET.parse(manifest)
    perms={e.get(ANDROID+"name") for e in tree.getroot().findall("uses-permission")}
    assert perms=={"android.permission.INTERNET","android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.FOREGROUND_SERVICE","android.permission.FOREGROUND_SERVICE_SPECIAL_USE"}
    application=tree.getroot().find("application")
    service=application.findall("service")[-1]
    assert service.get(ANDROID+"exported")=="false"
    assert service.get(ANDROID+"foregroundServiceType")=="specialUse"
    assert service.get(ANDROID+"stopWithTask")=="false"
    assert service.find("property").get(ANDROID+"name")=="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
    assert application.find("receiver") is None # no boot receiver
    assert application.get(ANDROID+"usesCleartextTraffic")=="false"
    before=(app.read_bytes(),manifest.read_bytes())
    second=apply(generated)
    assert second.returncode==0,second.stderr
    assert before==(app.read_bytes(),manifest.read_bytes())
    conflict=app.parent/"overlay/DockState.kt"
    conflict.write_text("existing unknown user code")
    failed=apply(generated)
    assert failed.returncode!=0
    assert conflict.read_text()=="existing unknown user code"
    bad= root/"bad-android"
    bad_app,bad_manifest,_=fixture(bad,bad_policy=True)
    before=(bad_app.read_bytes(),bad_manifest.read_bytes())
    failed=apply(bad)
    assert failed.returncode!=0
    assert before==(bad_app.read_bytes(),bad_manifest.read_bytes())
    generated=root/"fresh-expo-android"
    fresh_app,fresh_manifest,fresh_config=fixture(generated)
    fresh_config.unlink()
    t=ET.parse(fresh_manifest)
    a=t.getroot().find("application")
    a.attrib.pop(ANDROID+"networkSecurityConfig")
    a.set(ANDROID+"usesCleartextTraffic","true")
    t.write(fresh_manifest)
    r=apply(generated)
    assert r.returncode==0,r.stderr
    a=ET.parse(fresh_manifest).getroot().find("application")
    assert a.get(ANDROID+"networkSecurityConfig")=="@xml/openbot_network_security_config"
    assert a.get(ANDROID+"usesCleartextTraffic")=="false"
    cfg=ET.parse(fresh_config).getroot()
    assert cfg.find("base-config").get("cleartextTrafficPermitted")=="false"
    assert {d.text for d in cfg.findall(".//domain")}=={"127.0.0.1","localhost"}
    before=(fresh_app.read_bytes(),fresh_manifest.read_bytes(),fresh_config.read_bytes())
    assert apply(generated).returncode==0
    assert before==(fresh_app.read_bytes(),fresh_manifest.read_bytes(),fresh_config.read_bytes())
    print("PASS: fresh Expo network resource, loopback-only policy, generate/register, least permissions, idempotent, no unknown overwrite")
