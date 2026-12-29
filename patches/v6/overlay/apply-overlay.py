#!/usr/bin/env python3
"""Apply only to the generated Expo Android project for the local OpenBot variant.
Idempotent; refuses unknown package, conflicting service/source, and widened cleartext policy.
Run AFTER expo prebuild and BEFORE Gradle compilation.
"""
from pathlib import Path
import argparse
import re
import shutil
import xml.etree.ElementTree as ET
import sys

PKG="run.openbot.mobile.termux"
SUBPKG=PKG+".overlay"
ANDROID="http://schemas.android.com/apk/res/android"
A=lambda name:f"{{{ANDROID}}}{name}"
ET.register_namespace("android",ANDROID)
ET.register_namespace("tools","http://schemas.android.com/tools")
PERMISSIONS=[
    "android.permission.SYSTEM_ALERT_WINDOW",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
]
def die(message): raise RuntimeError(message)
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("android",type=Path,help="generated source/apps/mobile/android")
    directory=parser.parse_args().android.resolve()
    app=directory/"app"/"src"/"main"
    manifest=app/"AndroidManifest.xml"
    if not manifest.is_file():die("generated AndroidManifest.xml missing")
    applications=list((app/"java").rglob("MainApplication.kt"))
    if len(applications)!=1:die("expected a single generated MainApplication.kt")
    main=applications[0]
    source=main.read_text(encoding="utf8")
    if not re.search(r"(?m)^package\s+"+re.escape(PKG)+r"\s*$",source):die("MainApplication package mismatch; only OpenBot Local")
    registration="add("+SUBPKG+".OpenBotDockPackage())"
    if registration not in source:
        pattern=r"(PackageList\(this\)\.packages\.apply\s*\{)"
        if len(re.findall(pattern,source))!=1:die("Expo PackageList registration anchor changed")
        source=re.sub(pattern,r"\1\n          "+registration,source,count=1)
    elif source.count(registration)!=1:
        die("duplicate native package registration")
    parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    tree=ET.parse(manifest,parser=parser)
    root=tree.getroot()
    if root.tag!="manifest":die("unexpected manifest root")
    app_el=root.find("application")
    if app_el is None:die("application missing")
    # Expo prebuild may not generate a resource for this local variant. Install an
    # explicit loopback-only policy in the *generated build* when absent. Never
    # overwrite an existing unknown policy or permit remote cleartext.
    expected="@xml/openbot_network_security_config"
    config_path=app/"res"/"xml"/"openbot_network_security_config.xml"
    resource=app_el.get(A("networkSecurityConfig"))
    create_config=resource is None and not config_path.exists()
    if create_config:
        config=ET.fromstring("""<network-security-config>
          <base-config cleartextTrafficPermitted="false"/>
          <domain-config cleartextTrafficPermitted="true">
            <domain includeSubdomains="false">127.0.0.1</domain>
            <domain includeSubdomains="false">localhost</domain>
          </domain-config>
        </network-security-config>""")
        app_el.set(A("networkSecurityConfig"),expected)
        app_el.set(A("usesCleartextTraffic"),"false")
    elif resource!=expected or not config_path.is_file():
        die("conflicting OpenBot network security config; refusing to overwrite")
    else:
        config=ET.parse(config_path).getroot()
    if config.find("base-config") is None or config.find("base-config").get("cleartextTrafficPermitted")!="false":
        die("base cleartext policy must stay disabled")
    allowed={d.text.strip() for block in config.findall(".//domain-config") if block.get("cleartextTrafficPermitted")=="true"
             for d in block.findall("domain") if d.text}
    if allowed!={"127.0.0.1","localhost"}:die("unexpected cleartext domain allowlist")
    for perm in PERMISSIONS:
        existing=[el for el in root.findall("uses-permission") if el.get(A("name"))==perm]
        if len(existing)>1:die("duplicate permission "+perm)
        if not existing:
            index=list(root).index(app_el)
            root.insert(index,ET.Element("uses-permission",{A("name"):perm}))
    fqcn=SUBPKG+".OpenBotDockService"
    service_attrs={A("name"):fqcn,A("exported"):"false",A("foregroundServiceType"):"specialUse",A("stopWithTask"):"false"}
    subtype="Optional user-enabled compact local agent status overlay while using other apps; no screen capture or remote control"
    property_attrs={A("name"):"android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE",A("value"):subtype}
    services=[el for el in app_el.findall("service") if el.get(A("name")) in (fqcn,".overlay.OpenBotDockService")]
    if len(services)>1:die("duplicate overlay service")
    if services:
        service=services[0]
        if any(service.get(k)!=v for k,v in service_attrs.items()) or set(service.attrib)!=set(service_attrs):
            die("overlay service differs; refusing to overwrite")
        prop=service.find("property")
        if prop is None or prop.attrib!=property_attrs:die("overlay specialUse property differs")
    else:
        service=ET.SubElement(app_el,"service",service_attrs)
        ET.SubElement(service,"property",property_attrs)
    native=Path(__file__).resolve().parent/"native"
    target=main.parent/"overlay"
    names=sorted(p.name for p in native.iterdir() if p.suffix in (".kt",".java"))
    if names!=["DockSnapshotPolicy.java","DockSource.kt","DockState.kt","OpenBotDockModule.kt","OpenBotDockPackage.kt","OpenBotDockService.kt"]:
        die("native patch file list differs")
    for name in names:
        existing=target/name
        if existing.exists() and existing.read_bytes()!=(native/name).read_bytes():
            die("refusing to overwrite unknown native source: "+name)
    # All validations completed before writes; generated files only.
    if create_config:
        config_path.parent.mkdir(parents=True,exist_ok=True)
        ET.indent(config,space="  ")
        ET.ElementTree(config).write(config_path,encoding="utf-8",xml_declaration=True)
    target.mkdir(exist_ok=True)
    for name in names:shutil.copyfile(native/name,target/name)
    main.write_text(source,encoding="utf8")
    ET.indent(tree,space="  ")
    tree.write(manifest,encoding="utf-8",xml_declaration=True)
    print("Overlay native module registered; permissions, specialUse FGS, and loopback policy verified.")
if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("Overlay patch failed: "+str(exc),file=sys.stderr)
        sys.exit(1)
