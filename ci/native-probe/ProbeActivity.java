package ai.openbot.runtimeprobe;
import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;
import android.widget.ScrollView;
import java.io.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
public final class ProbeActivity extends Activity {
 private TextView status;
 private void show(String s){runOnUiThread(()->status.setText(s));}
 private void copy(String name,File target)throws IOException{
  try(InputStream in=getAssets().open(name);OutputStream out=new FileOutputStream(target)){byte[] b=new byte[8192];for(int n;(n=in.read(b))>=0;)out.write(b,0,n);}
 }
 private void result(String text)throws IOException{
  File t=new File(getFilesDir(),"result.tmp"),r=new File(getFilesDir(),"result.txt");
  try(FileOutputStream o=new FileOutputStream(t)){o.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));o.getFD().sync();}
  if(!t.renameTo(r))throw new IOException("Could not record test result");
 }
 @Override public void onCreate(Bundle state){super.onCreate(state);status=new TextView(this);status.setPadding(24,24,24,24);status.setText("OpenBot runtime test only. No accounts or existing data. Testing native Android service…");ScrollView scroll=new ScrollView(this);scroll.addView(status);setContentView(scroll);if(state==null)new Thread(this::test,"OpenBot-probe").start();}
 private void test(){Process p=null;try{
  File root=new File(getFilesDir(),"probe-root").getCanonicalFile();File home=new File(getFilesDir(),"probe-home");root.mkdirs();home.mkdirs();
  File script=new File(getFilesDir(),"check.ts"),service=new File(getFilesDir(),"agentservice.js");copy("check.ts",script);copy("agentservice.js",service);
  File binary=new File(getApplicationInfo().nativeLibraryDir,"libopenbot_bun.so");if(!binary.isFile()||!binary.canExecute())throw new IOException("APK native runtime is not executable");
  ProcessBuilder pb=new ProcessBuilder(binary.getAbsolutePath(),script.getAbsolutePath(),service.getAbsolutePath());pb.directory(getFilesDir());pb.redirectErrorStream(true);
  Map<String,String> env=pb.environment();Map<String,String> inherited=new HashMap<>(env);env.clear();for(String k:new String[]{"ANDROID_ROOT","ANDROID_DATA","LD_LIBRARY_PATH"})if(inherited.containsKey(k))env.put(k,inherited.get(k));
  env.put("HOME",home.getCanonicalPath());env.put("TMPDIR",home.getCanonicalPath());env.put("PATH","/system/bin");env.put("OPENBOT_PROBE_ROOT",root.getCanonicalPath());
  p=pb.start();final Process child=p;StringBuffer captured=new StringBuffer();
  Thread reader=new Thread(()->{try(BufferedReader r=new BufferedReader(new InputStreamReader(child.getInputStream()))){String line;while((line=r.readLine())!=null){synchronized(captured){captured.append(line).append('\n');if(captured.length()>24000)captured.delete(0,captured.length()-24000);}}}catch(IOException ignored){}});reader.start();
  if(!p.waitFor(100,TimeUnit.SECONDS)){p.destroyForcibly();throw new IOException("Runtime probe timed out");}reader.join(3000);
  String raw=captured.toString().replaceAll("[A-Za-z0-9_-]{43,}","[redacted]");
  if(p.exitValue()!=0||!raw.contains("\"agentService\":\"ready\"")||!raw.contains("\"shutdown\":\"ok\""))throw new IOException("Native process failed ("+p.exitValue()+") "+raw);
  String report="PASS: Android app sandbox and actual OpenBot AgentService lifecycle (providers intentionally disabled)\n"+raw;
  result(report);show(report);
 }catch(Throwable e){String error="FAIL: "+String.valueOf(e).replaceAll("[A-Za-z0-9_-]{43,}","[redacted]");try{result(error);}catch(IOException ignored){}show(error);}finally{if(p!=null&&p.isAlive())p.destroyForcibly();}}
}