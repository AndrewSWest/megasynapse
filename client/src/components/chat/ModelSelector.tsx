import { useState } from "react";
import { ChevronDown, Cpu } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { DEFAULT_MODEL, type AvailableModel } from "@shared/config";

interface ModelOption {
  id: AvailableModel;
  name: string;
  description: string;
  isDefault?: boolean;
}

interface ModelSelectorProps {
  selectedModel: AvailableModel;
  onModelChange: (modelId: AvailableModel) => void;
  disabled?: boolean;
}

const MODEL_OPTIONS: ModelOption[] = [
  {
    id: "gpt-5",
    name: "GPT-5",
    description: "Latest and most advanced model with superior capabilities",
    isDefault: DEFAULT_MODEL === "gpt-5",
  },
  {
    id: "gpt-4o",
    name: "GPT-4o",
    description: "Most capable model, best for complex reasoning",
    isDefault: DEFAULT_MODEL === "gpt-4o",
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    description: "Faster and more cost-effective",
    isDefault: DEFAULT_MODEL === "gpt-4o-mini",
  },
  {
    id: "gpt-4-turbo",
    name: "GPT-4 Turbo",
    description: "Previous generation, reliable performance",
    isDefault: DEFAULT_MODEL === "gpt-4-turbo",
  },
  {
    id: "gpt-3.5-turbo",
    name: "GPT-3.5 Turbo", 
    description: "Fast and efficient for simpler tasks",
    isDefault: DEFAULT_MODEL === "gpt-3.5-turbo",
  },
];

export default function ModelSelector({ selectedModel, onModelChange, disabled = false }: ModelSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  
  const currentModel = MODEL_OPTIONS.find(model => model.id === selectedModel) || MODEL_OPTIONS[0];

  const handleModelSelect = (modelId: AvailableModel) => {
    onModelChange(modelId);
    setIsOpen(false);
  };

  return (
    <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="h-8 px-3 text-xs font-medium bg-secondary/50 hover:bg-secondary/70 border-border/50 transition-colors group"
          disabled={disabled}
          data-testid="button-model-selector"
        >
          <Cpu className="h-3 w-3 mr-1.5 text-muted-foreground" />
          <Badge 
            variant="secondary" 
            className="bg-transparent border-none p-0 text-xs font-medium text-foreground"
          >
            {currentModel.name}
          </Badge>
          <ChevronDown className="h-3 w-3 ml-1.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </DropdownMenuTrigger>
      
      <DropdownMenuContent align="start" className="w-64">
        {MODEL_OPTIONS.map((model) => (
          <DropdownMenuItem
            key={model.id}
            onClick={() => handleModelSelect(model.id)}
            className="flex flex-col items-start p-3 cursor-pointer"
            data-testid={`model-option-${model.id}`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="font-medium text-sm">
                {model.name}
                {model.isDefault && (
                  <Badge variant="outline" className="ml-2 text-xs">
                    Default
                  </Badge>
                )}
              </span>
              {selectedModel === model.id && (
                <div className="h-2 w-2 bg-emerald rounded-full" />
              )}
            </div>
            <span className="text-xs text-muted-foreground mt-1">
              {model.description}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}