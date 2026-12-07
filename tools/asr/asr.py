# On-device transcription of recordings (FunASR SenseVoiceSmall: Chinese, English, Cantonese, Japanese, Korean). Nothing leaves this machine.
#   ~/.local/share/equator-asr/venv/bin/python -I tools/asr/asr.py <16k mono wav>
# Output: one JSON line {"text": "...", "lang": "zh|en|yue|ja|ko|..."}
import sys, json, re, os
os.environ.setdefault("MODELSCOPE_CACHE", os.path.expanduser("~/.cache/modelscope"))
from funasr import AutoModel
from funasr.utils.postprocess_utils import rich_transcription_postprocess
m = AutoModel(model="iic/SenseVoiceSmall", vad_model="fsmn-vad", vad_kwargs={"max_single_segment_time": 30000}, disable_update=True, device="cpu", log_level="ERROR")
r = m.generate(input=sys.argv[1], language="auto", use_itn=True, batch_size_s=60, merge_vad=True, merge_length_s=15)
raw = " ".join(x.get("text", "") for x in r)
lang = (re.findall(r"<\|(zh|en|yue|ja|ko|nospeech)\|>", raw) or [""])[0]
print(json.dumps({"text": rich_transcription_postprocess(raw).strip(), "lang": lang}, ensure_ascii=False))
