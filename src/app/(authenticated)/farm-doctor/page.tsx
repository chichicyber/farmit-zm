'use client';

import { diagnoseFarmIssue } from '@/ai/flows/diagnose-farm-issue';
import { offlineDiagnosis } from '@/lib/farm-doctor-offline';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Bot,
  Camera,
  Sparkles,
  Stethoscope,
  Mic,
  StopCircle,
} from 'lucide-react';
import { useRef, useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AIThinking, VoiceStatus } from '@/components/loading';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Image from 'next/image';
import { useAuth } from '@/hooks/use-auth';
import { useFirestore } from '@/firebase';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { DIAGNOSES, SCHEMA_VERSION, USERS } from '@/lib/schema';
import { useLanguage } from '@/contexts/language-context';
import { transcribeAudio } from '@/ai/flows/transcribe-audio';

const formSchema = z.object({
  question: z
    .string()
    .min(10, 'Please describe the issue in at least 10 characters.'),
});

// Helper function for client-side image processing
const resizeAndProcessImage = (file: File): Promise<Blob> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      if (!event.target?.result) {
        return reject(new Error('Failed to read file.'));
      }
      const img = document.createElement('img');
      img.src = event.target.result as string;
      img.onload = () => {
        const MAX_SIDE = 1024;
        let { width, height } = img;

        if (width > height) {
          if (width > MAX_SIDE) {
            height *= MAX_SIDE / width;
            width = MAX_SIDE;
          }
        } else {
          if (height > MAX_SIDE) {
            width *= MAX_SIDE / height;
            height = MAX_SIDE;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('Could not get canvas context.'));
        }
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              return reject(new Error('Canvas to Blob conversion failed.'));
            }
            resolve(blob);
          },
          'image/jpeg',
          0.8
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

export default function FarmDoctorPage() {
  const { t } = useLanguage();
  const [diagnosis, setDiagnosis] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isImageProcessing, setIsImageProcessing] = useState(false);
  const [processedImage, setProcessedImage] = useState<Blob | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const { user, getIdToken } = useAuth();
  const firestore = useFirestore();

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const [isVoiceQuery, setIsVoiceQuery] = useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      question: '',
    },
  });

  // Clean up the object URL to prevent memory leaks
  useEffect(() => {
    return () => {
      if (imagePreview) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (file) {
      setIsImageProcessing(true);
      toast({
        title: t('farmDoctor.imageProcessing.toast.title'),
        description: t('farmDoctor.imageProcessing.toast.description'),
      });

      try {
        const blob = await resizeAndProcessImage(file);
        setProcessedImage(blob);

        if (imagePreview) {
          URL.revokeObjectURL(imagePreview);
        }
        setImagePreview(URL.createObjectURL(blob));

        toast({
          title: t('farmDoctor.imageReady.toast.title'),
          description: t('farmDoctor.imageReady.toast.description'),
        });
      } catch (error) {
        console.error('Image processing error:', error);
        toast({
          variant: 'destructive',
          title: t('farmDoctor.imageError.toast.title'),
          description: t('farmDoctor.imageError.toast.description'),
        });
        setProcessedImage(null);
        setImagePreview(null);
      } finally {
        setIsImageProcessing(false);
        // Reset file input to allow selecting the same file again
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const blobToDataUrl = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsLoading(true);
    setDiagnosis('');
    // On phones the answer card sits below the form: bring it into view
    if (window.matchMedia('(max-width: 767px)').matches) {
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }

    try {
      let imageDataUri: string | undefined = undefined;
      if (processedImage) {
        imageDataUri = await blobToDataUrl(processedImage);
      }

      const response = await diagnoseFarmIssue(await getIdToken(), {
        question: values.question,
        image: imageDataUri,
        isVoice: isVoiceQuery,
      });
      if (!response.ok) {
        throw new Error(response.error);
      }
      const result = response.answer;

      setDiagnosis(result);

      if (user && firestore && result) {
        try {
          await addDoc(collection(firestore, USERS, user.uid, DIAGNOSES), {
            userId: user.uid,
            question: values.question,
            diagnosis: result,
            createdAt: serverTimestamp(),
            schemaVersion: SCHEMA_VERSION,
          });
        } catch (e) {
          console.error('Could not save diagnosis to Firestore', e);
        }
      }
    } catch (error: any) {
      console.error('Diagnosis submission error:', error);
      const message: string = error?.message || '';
      // Sign-in and input problems need the farmer to act; anything else (AI quota, outage,
      // no connection) falls back to the built-in guide so they still get an answer.
      if (/signed in|session has expired|Invalid input/i.test(message)) {
        toast({
          variant: 'destructive',
          title: t('farmDoctor.diagnosisError.toast.title'),
          description: message || t('farmDoctor.diagnosisError.toast.description'),
        });
      } else {
        setDiagnosis(offlineDiagnosis(values.question));
        toast({
          title: 'Showing the offline guide',
          description: message
            ? `The AI is unavailable (${message}) so here is guidance from Farmit's built-in guide.`
            : "The AI is unavailable, so here is guidance from Farmit's built-in guide.",
        });
      }
    } finally {
      setIsLoading(false);
      setIsVoiceQuery(false);
    }
  }

  const handleVoiceSearch = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      // The onstop event will handle the transcription
    } else {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        toast({
          variant: 'destructive',
          title: t('farmDoctor.voiceSearch.notSupported.title'),
          description: t('farmDoctor.voiceSearch.notSupported.description'),
        });
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        setIsRecording(true);
        const mediaRecorder = new MediaRecorder(stream, {
          mimeType: 'audio/webm',
        });
        mediaRecorderRef.current = mediaRecorder;
        const audioChunks: Blob[] = [];

        mediaRecorder.ondataavailable = (event) => {
          audioChunks.push(event.data);
        };

        mediaRecorder.onstop = async () => {
          const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
          const reader = new FileReader();
          reader.readAsDataURL(audioBlob);
          reader.onloadend = async () => {
            const base64Audio = reader.result as string;
            setIsTranscribing(true);
            try {
              const transcript = await transcribeAudio(await getIdToken(), base64Audio);
              form.setValue('question', transcript, { shouldValidate: true });
              setIsVoiceQuery(true);
            } catch (error: any) {
              console.error(error);
              toast({
                variant: 'destructive',
                title: t('farmDoctor.voiceSearch.transcriptionError.title'),
                description:
                  error.message ||
                  t('farmDoctor.voiceSearch.transcriptionError.description'),
              });
            } finally {
              setIsTranscribing(false);
            }
          };
          // Stop all tracks to release the microphone
          stream.getTracks().forEach((track) => track.stop());
        };

        mediaRecorder.start();
      } catch (err) {
        console.error('Error accessing microphone:', err);
        toast({
          variant: 'destructive',
          title: t('farmDoctor.voiceSearch.micPermissionError.title'),
          description: t(
            'farmDoctor.voiceSearch.micPermissionError.description'
          ),
        });
        setIsRecording(false);
      }
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight">
          <span className="icon-tile h-12 w-12 bg-primary/10 text-primary [&_svg]:h-6 [&_svg]:w-6"><Stethoscope /></span>
          {t('farmDoctor.title')}
        </h1>
        <p className="text-muted-foreground">{t('farmDoctor.description')}</p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="md:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle>{t('farmDoctor.submitCaseCard.title')}</CardTitle>
              <CardDescription>
                {t('farmDoctor.submitCaseCard.description')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...form}>
                <form
                  onSubmit={form.handleSubmit(onSubmit)}
                  className="space-y-6"
                >
                  <FormField
                    control={form.control}
                    name="question"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('farmDoctor.submitCaseCard.issueLabel')}
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder={t(
                              'farmDoctor.submitCaseCard.issuePlaceholder'
                            )}
                            {...field}
                            onChange={(e) => {
                              field.onChange(e);
                              setIsVoiceQuery(false);
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="space-y-2">
                    <FormLabel>
                      {t('farmDoctor.submitCaseCard.photoLabel')}
                    </FormLabel>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      className="hidden"
                      disabled={isImageProcessing}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={() => fileInputRef.current?.click()}
                      loading={isImageProcessing}
                    >
                      <Camera />
                      {isImageProcessing
                        ? t('farmDoctor.submitCaseCard.processingButton')
                        : t('farmDoctor.submitCaseCard.uploadButton')}
                    </Button>
                  </div>

                  {imagePreview && (
                    <div className="relative aspect-video w-full overflow-hidden rounded-xl shadow-soft ring-1 ring-border animate-in fade-in-0 zoom-in-95 duration-300">
                      <Image
                        src={imagePreview}
                        alt={t('farmDoctor.submitCaseCard.imagePreviewAlt')}
                        fill
                        className="object-cover"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <Button
                      type="submit"
                      className="h-11 flex-grow"
                      loading={isLoading}
                      disabled={isImageProcessing || isRecording || isTranscribing}
                    >
                      <Stethoscope />
                      {isLoading
                        ? t('farmDoctor.submitCaseCard.diagnosingButton')
                        : t('farmDoctor.submitCaseCard.getDiagnosisButton')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={handleVoiceSearch}
                      className={isRecording ? 'h-11 w-11 border-destructive/40 bg-destructive/10' : 'h-11 w-11'}
                      loading={isTranscribing}
                      disabled={isLoading || isImageProcessing}
                      title={
                        isRecording
                          ? t('farmDoctor.voiceSearch.stopRecording')
                          : t('farmDoctor.voiceSearch.startRecording')
                      }
                    >
                      {isRecording ? (
                        <StopCircle className="h-5 w-5 animate-pulse text-destructive" />
                      ) : (
                        <Mic className="h-5 w-5" />
                      )}
                      <span className="sr-only">
                        {isRecording
                          ? t('farmDoctor.voiceSearch.stopRecording')
                          : t('farmDoctor.voiceSearch.startRecording')}
                      </span>
                    </Button>
                  </div>
                  <VoiceStatus recording={isRecording} transcribing={isTranscribing} />
                </form>
              </Form>
            </CardContent>
          </Card>
        </div>

        <div ref={resultRef} className="scroll-mt-20 md:col-span-2">
          <Card className="min-h-full">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-accent" />
                {t('farmDoctor.diagnosisCard.title')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <AIThinking withPhoto={!!processedImage} />
              ) : diagnosis ? (
                <div className="ai-answer animate-in fade-in-0 duration-500">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {diagnosis}
                  </ReactMarkdown>
                </div>
              ) : (
                <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center text-muted-foreground">
                  <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <Bot className="h-8 w-8" />
                  </span>
                  <p className="mt-4 max-w-xs text-sm">
                    {t('farmDoctor.diagnosisCard.placeholder')}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
