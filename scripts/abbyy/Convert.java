import com.abbyy.FREngine.*;
import de.elo.ocrsrv.worker.AbbyyLicense;
import java.io.InputStream;
import java.nio.file.*;

// Converts a PDF with ABBYY FineReader Engine, using the engine and the licence classes ELO ships.
// Nothing secret is printed: the licence data is only handed from ELO's class to the engine.
public class Convert {
  public static void main(String[] args) throws Exception {
    Path in = Paths.get(args[0]);
    Path out = Paths.get(args[1]);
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
      IEngine engine = Engine.InitializeEngine("C:\\ELO\\prog\\ocr12\\FineReader Engine\\Bin64", licence.getKey(),
          licenceFile.toString(), licence.getPassword(), "", tempDir.toString(), true);
      System.out.println("ENGINE loaded");
      try {
        IFRDocument doc = engine.CreateFRDocument();
        try {
          doc.AddImageFile(in.toString(), null, null);
          IDocumentProcessingParams params = engine.CreateDocumentProcessingParams();
          params.getPageProcessingParams().getRecognizerParams().SetPredefinedTextLanguage("German");
          long t0 = System.currentTimeMillis();
          doc.Process(params);
          System.out.println("PROCESS ok in " + (System.currentTimeMillis() - t0) + " ms, pages=" + doc.getPages().getCount());
          String[] names = {"docx", "html", "rtf", "xlsx", "odt", "txt"};
          FileExportFormatEnum[] formats = {FileExportFormatEnum.FEF_DOCX, FileExportFormatEnum.FEF_HTMLUnicodeDefaults, FileExportFormatEnum.FEF_RTF,
              FileExportFormatEnum.FEF_XLSX, FileExportFormatEnum.FEF_ODT, FileExportFormatEnum.FEF_TextUnicodeDefaults};
          for (int i = 0; i < names.length; i++) {
            Path target = out.resolve("result." + names[i]);
            try {
              doc.Export(target.toString(), formats[i], null);
              System.out.println("EXPORT " + names[i] + " ok " + Files.size(target) + " bytes");
            } catch (Throwable e) {
              System.out.println("EXPORT " + names[i] + " FAILED " + e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage()).replaceAll("\\s+", " "));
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
    }
  }
}
