import com.abbyy.FREngine.*;
import de.elo.ocrsrv.worker.AbbyyLicense;
import java.io.InputStream;
import java.nio.file.*;

// Converts a document with the ABBYY FineReader Engine that ELO installed on this machine.
// It uses ELO's own licence class from the Textreader's jar: the licence data is only handed from that class
// to the engine, never printed, copied elsewhere or stored in this repository.
//
//   java -cp "<...>\ELO-Textreader-1\prog\ocr-worker\*" Convert.java <input> <output dir> <FineReader Bin64 dir> <language> <formats>
//   formats: a comma separated list of docx, html, rtf, xlsx, odt, txt, xml (xml has the position of every character)
public class Convert {
  public static void main(String[] args) throws Exception {
    Path in = Paths.get(args[0]);
    Path out = Paths.get(args[1]);
    String dllDir = args[2];
    String language = args[3];
    String[] wanted = args[4].split(",");
    Files.createDirectories(out);
    Path licenceDir = Files.createTempDirectory("fre-lic");
    Path tempDir = Files.createTempDirectory("fre-tmp");
    AbbyyLicense licence = AbbyyLicense.WIN;
    Path licenceFile = Paths.get(licence.getFileInLicenseDir(licenceDir.toString()));
    try (InputStream is = Convert.class.getClassLoader().getResourceAsStream("license/" + licence.getFile())) {
      if (is == null) throw new IllegalStateException("licence resource not found in the ELO jar");
      Files.copy(is, licenceFile);
    }
    try {
      IEngine engine = Engine.InitializeEngine(dllDir, licence.getKey(), licenceFile.toString(), licence.getPassword(), "", tempDir.toString(), true);
      System.out.println("ENGINE loaded");
      try {
        IFRDocument doc = engine.CreateFRDocument();
        try {
          doc.AddImageFile(in.toString(), null, null);
          IDocumentProcessingParams params = engine.CreateDocumentProcessingParams();
          params.getPageProcessingParams().getRecognizerParams().SetPredefinedTextLanguage(language);
          long t0 = System.currentTimeMillis();
          doc.Process(params);
          System.out.println("PROCESS ok in " + (System.currentTimeMillis() - t0) + " ms, pages=" + doc.getPages().getCount());
          for (String name : wanted) {
            FileExportFormatEnum format = formatOf(name);
            Path target = out.resolve("result." + name);
            try {
              doc.Export(target.toString(), format, null);
              System.out.println("EXPORT " + name + " ok " + Files.size(target) + " bytes");
            } catch (Throwable e) {
              System.out.println("EXPORT " + name + " FAILED " + e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage()).replaceAll("\\s+", " "));
            }
          }
        } finally {
          doc.Close();
        }
      } finally {
        Engine.DeinitializeEngine();
      }
    } finally {
      Files.deleteIfExists(licenceFile);
      Files.deleteIfExists(licenceDir);
      deleteTree(tempDir);
    }
  }

  private static void deleteTree(Path root) {
    try (java.util.stream.Stream<Path> walk = Files.walk(root)) {
      walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
    } catch (Exception ignored) {
      // a leftover temp folder is harmless
    }
  }

  private static FileExportFormatEnum formatOf(String name) {
    switch (name) {
      case "docx": return FileExportFormatEnum.FEF_DOCX;
      case "html": return FileExportFormatEnum.FEF_HTMLUnicodeDefaults;
      case "rtf": return FileExportFormatEnum.FEF_RTF;
      case "xlsx": return FileExportFormatEnum.FEF_XLSX;
      case "odt": return FileExportFormatEnum.FEF_ODT;
      case "txt": return FileExportFormatEnum.FEF_TextUnicodeDefaults;
      case "xml": return FileExportFormatEnum.FEF_XML;
      default: throw new IllegalArgumentException("unknown format " + name);
    }
  }
}
