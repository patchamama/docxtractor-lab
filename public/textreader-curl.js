// curl commands that ask the Indexserver for what the Textreader produced. Every command was run
// against the test VM; the text is shown in the Textreader tab and copied into the README.
export const CURL_EXAMPLE = `HOST=http://<server>:9090        # where you reach the Indexserver
IX=$HOST/ix-Contelo               # its web application
AUTH="user:password"              # an ELO user

# 1) Ask for the results of an archived document (objId = its ELO object id)
curl -s -u "$AUTH" -H "Content-Type: application/json" -X POST "$IX/rest/IXServicePortIF/checkoutDoc" -d '{"objId":"358786","editInfoZ":{"bset":"-1","sordZ":{"bset":"72057594037927935"}},"lockZ":{"bset":"0"}}' -o doc.json
# result.document.docs[0].fulltextContent.url = the text; result.document.docs[0].preview.url = the preview PDF.
# Both are missing until the Textreader has finished: repeat the call every few seconds.

# 2) Download them. ELO answers with its internal host name (https://SRV01:9093/...): keep path and query only.
FT=$(jq -r '.result.document.docs[0].fulltextContent.url' doc.json | sed -E 's#^https?://[^/]+##')
PV=$(jq -r '.result.document.docs[0].preview.url' doc.json | sed -E 's#^https?://[^/]+##')
curl -s -u "$AUTH" "$HOST$FT" -o text.txt
curl -s -u "$AUTH" "$HOST$PV" -o preview.pdf

# 3) Direct OCR of an image, with the position of every character (output format 7; 4 returns a searchable PDF)
B64=$(base64 -w0 scan.png)
printf '{"ocrInfo":{"recognizeFile":{"imageData":{"data":"%s","contentType":".png"},"pageNo":0,"outputFormat":7,"recognizeLangs":["German"]}}}' "$B64" > request.json
curl -s -u "$AUTH" -H "Content-Type: application/json" -X POST "$IX/rest/IXServicePortIF/processOcr" -d @request.json -o ocr.json
U=$(jq -r '.result.recognizeFile.textData.stream.url' ocr.json)
curl -s -u "$AUTH" "$IX/rest/$U" -o positions.xml   # UTF-16 XML; the stream can be read only once`;
